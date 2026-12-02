import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { createError, createResult } from "../utils/controllerResponse.js";
import { createGroupWithProvisioning as createGroupRepository } from "../repositories/group.repository.js";

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_CATEGORY_LENGTH = 64;
const ALLOWED_PAYLOAD_KEYS = new Set([
  "name",
  "description",
  "category",
  "targetAmount",
  "currency",
  "maxMembers",
]);

const normalizeText = (value, { required, minLength = 0, maxLength }) => {
  if (value === undefined && !required) return "";
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if ((required && normalized.length < minLength) || normalized.length > maxLength) return null;
  return normalized;
};

const toCents = (amount) => {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  const decimalAmount = String(amount);
  if (!/^\d+(?:\.\d{1,2})?$/.test(decimalAmount)) return null;

  const [whole, fractional = ""] = decimalAmount.split(".");
  const cents = Number(whole) * 100 + Number((fractional + "00").slice(0, 2));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
};

const parseIdempotencyKey = (value) => {
  if (typeof value !== "string") return null;
  const key = value.trim();
  if (key.length < 8 || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) return null;
  return key;
};

const parsePayload = (payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "A valid group request is required." };
  }
  if (Object.keys(payload).some((key) => !ALLOWED_PAYLOAD_KEYS.has(key))) {
    return { error: "The request contains unsupported fields." };
  }

  const name = normalizeText(payload.name, { required: true, minLength: 2, maxLength: MAX_NAME_LENGTH });
  const description = normalizeText(payload.description, { maxLength: MAX_DESCRIPTION_LENGTH });
  const category = normalizeText(payload.category, { required: true, minLength: 2, maxLength: MAX_CATEGORY_LENGTH });
  const targetAmountCents = toCents(payload.targetAmount);
  const currency = payload.currency === undefined ? "ZAR" : payload.currency;
  const maxMembers = payload.maxMembers;

  if (name === null) return { error: `Group name must contain 2 to ${MAX_NAME_LENGTH} characters.` };
  if (description === null) return { error: `Description must be a string of at most ${MAX_DESCRIPTION_LENGTH} characters.` };
  if (category === null) return { error: `Category must contain 2 to ${MAX_CATEGORY_LENGTH} characters.` };
  if (targetAmountCents === null) return { error: "Target amount must be a positive amount with no more than two decimal places." };
  if (currency !== "ZAR") return { error: "Only ZAR currency is supported." };
  if (!Number.isSafeInteger(maxMembers) || maxMembers < 1) {
    return { error: "Maximum members must be a positive whole number." };
  }

  return {
    value: {
      name,
      description,
      category,
      targetAmountCents,
      currency,
      maxMembers,
    },
  };
};

const hashRequest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const serializeCreatedGroup = ({ group, account }) => ({
  group: {
    id: String(group._id),
    groupReference: group.groupReference,
    name: group.name,
    description: group.description,
    category: group.category,
    owner: String(group.owner),
    targetAmount: Number((group.targetAmountCents / 100).toFixed(2)),
    targetAmountCents: group.targetAmountCents,
    currency: group.currency,
    maxMembers: group.maxMembers,
    currentMemberCount: group.currentMemberCount,
    visibility: group.visibility,
    status: group.status,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  },
  account: {
    id: String(account._id),
    accountReference: account.accountReference,
    accountName: account.accountName,
    balance: Number((account.balanceCents / 100).toFixed(2)),
    balanceCents: account.balanceCents,
    currency: account.currency,
    status: account.status,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  },
});

export const createGroupService = ({ repository = { createGroupWithProvisioning: createGroupRepository } } = {}) => {
  const create = async (principal, payload, rawIdempotencyKey) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) {
      return createError(401, "Session expired.");
    }

    const parsed = parsePayload(payload);
    if (parsed.error) return createError(400, parsed.error);

    const idempotencyKey = parseIdempotencyKey(rawIdempotencyKey);
    if (!idempotencyKey) {
      return createError(400, "A valid Idempotency-Key header is required.");
    }

    const requestHash = hashRequest(parsed.value);
    const result = await repository.createGroupWithProvisioning({
      ownerId: principal.id,
      role: principal.role,
      group: parsed.value,
      accountName: `${parsed.value.name} Group Account`,
      idempotencyKey,
      requestHash,
    });

    if (result?.kind === "ineligible") {
      return createError(403, "Only verified, active users can create groups.");
    }
    if (result?.kind === "conflict") {
      return createError(409, "This Idempotency-Key was already used for a different request.");
    }
    if (!result || !["created", "replayed"].includes(result.kind) || !result.group || !result.account) {
      throw new Error("Group provisioning returned an invalid result.");
    }

    return createResult(201, {
      success: true,
      message: "Group created successfully.",
      ...serializeCreatedGroup(result),
    });
  };

  return { create };
};

const groupService = createGroupService();
export const createGroup = (...args) => groupService.create(...args);
