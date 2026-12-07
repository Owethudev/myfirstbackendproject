import { DEFAULT_FRONTEND_ORIGIN } from "../config/constants.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { createError, createResult } from "../utils/controllerResponse.js";
import { sendGroupInvitationEmail, sendGroupRefundReceiptEmail } from "../config/email.js";
import { paystackTestGateway } from "../config/paystack.js";
import {
  createGroupWithProvisioning as createGroupRepository,
  createPendingContribution as createPendingContributionRepository,
  saveContributionCheckout as saveContributionCheckoutRepository,
  getContributionForVerification as getContributionForVerificationRepository,
  completePaystackTestContribution as completePaystackTestContributionRepository,
  failPaystackTestContribution as failPaystackTestContributionRepository,
  searchInviteCandidates as searchInviteCandidatesRepository,
  createInvitation as createInvitationRepository,
  updateInvitationEmailStatus as updateInvitationEmailStatusRepository,
  respondToInvitation as respondToInvitationRepository,
  discoverGroups as discoverGroupsRepository,
  listMyGroups as listMyGroupsRepository,
  getPublicGroup as getPublicGroupRepository,
  requestMembership as requestMembershipRepository,
  listMembershipRequests as listMembershipRequestsRepository,
  decideMembership as decideMembershipRepository,
  startGroupDeletionRequest as startGroupDeletionRequestRepository,
  decideGroupDeletionRequest as decideGroupDeletionRequestRepository,
  resendGroupDeletionRequest as resendGroupDeletionRequestRepository,
  getGroupDeletionRequest as getGroupDeletionRequestRepository,
  listGroupDeletionRefundWork as listGroupDeletionRefundWorkRepository,
  listGroupDeletionRequestsForProcessing as listGroupDeletionRequestsForProcessingRepository,
  retryGroupDeletionRefunds as retryGroupDeletionRefundsRepository,
  updateGroupDeletionRefundStatus as updateGroupDeletionRefundStatusRepository,
  listGroupDeletionReceipts as listGroupDeletionReceiptsRepository,
  markGroupDeletionReceiptSent as markGroupDeletionReceiptSentRepository,
  completeGroupDeletion as completeGroupDeletionRepository,
} from "../repositories/group.repository.js";

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_CATEGORY_LENGTH = 64;
const MAX_GROUP_DISCOVERY_OFFSET = 100000;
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

const serializePublicGroup = (group) => ({
  id: String(group._id),
  groupReference: group.groupReference,
  name: group.name,
  description: group.description,
  category: group.category,
  targetAmount: Number((group.targetAmountCents / 100).toFixed(2)),
  currency: group.currency,
  currentMemberCount: group.currentMemberCount,
  maxMembers: group.maxMembers,
  owner: group.owner ? { username: group.owner.username } : null,
  status: group.status,
  createdAt: group.createdAt,
  ...(group.updatedAt ? { updatedAt: group.updatedAt } : {}),
});

const parsePage = (value, fallback, max = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : null;
};

const parseGroupId = (value) => mongoose.isObjectIdOrHexString(value);

export const createGroupService = ({ repository = {
  createGroupWithProvisioning: createGroupRepository,
  createPendingContribution: createPendingContributionRepository,
  saveContributionCheckout: saveContributionCheckoutRepository,
  getContributionForVerification: getContributionForVerificationRepository,
  completePaystackTestContribution: completePaystackTestContributionRepository,
  failPaystackTestContribution: failPaystackTestContributionRepository,
  searchInviteCandidates: searchInviteCandidatesRepository,
  createInvitation: createInvitationRepository,
  updateInvitationEmailStatus: updateInvitationEmailStatusRepository,
  respondToInvitation: respondToInvitationRepository,
  discoverGroups: discoverGroupsRepository,
  listMyGroups: listMyGroupsRepository,
  getPublicGroup: getPublicGroupRepository,
  requestMembership: requestMembershipRepository,
  listMembershipRequests: listMembershipRequestsRepository,
  decideMembership: decideMembershipRepository,
  startGroupDeletionRequest: startGroupDeletionRequestRepository,
  decideGroupDeletionRequest: decideGroupDeletionRequestRepository,
  resendGroupDeletionRequest: resendGroupDeletionRequestRepository,
  getGroupDeletionRequest: getGroupDeletionRequestRepository,
  listGroupDeletionRefundWork: listGroupDeletionRefundWorkRepository,
  listGroupDeletionRequestsForProcessing: listGroupDeletionRequestsForProcessingRepository,
  retryGroupDeletionRefunds: retryGroupDeletionRefundsRepository,
  updateGroupDeletionRefundStatus: updateGroupDeletionRefundStatusRepository,
  listGroupDeletionReceipts: listGroupDeletionReceiptsRepository,
  markGroupDeletionReceiptSent: markGroupDeletionReceiptSentRepository,
  completeGroupDeletion: completeGroupDeletionRepository,
}, sendInvitationEmail = sendGroupInvitationEmail, sendRefundReceiptEmail = sendGroupRefundReceiptEmail, paystackGateway = paystackTestGateway, logger = console } = {}) => {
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

  const discover = async (query = {}) => {
    const page = parsePage(query.page, 1);
    const limit = parsePage(query.limit, 20, 100);
    const search = query.search === undefined ? undefined : typeof query.search === "string" ? query.search.trim() : null;
    const category = query.category === undefined ? undefined : typeof query.category === "string" ? query.category.trim() : null;
    const status = query.status === undefined ? "ACTIVE" : query.status;
    if (page === null || limit === null || search === null || category === null ||
      (search !== undefined && search.length > 80) || (category !== undefined && (category.length < 2 || category.length > 64)) ||
      (page - 1) * limit > MAX_GROUP_DISCOVERY_OFFSET ||
      !["ACTIVE", "SUSPENDED", "ARCHIVED"].includes(status)) {
      return createError(400, "Invalid group discovery filters.");
    }
    const result = await repository.discoverGroups({ page, limit, search: search || undefined, category: category || undefined, status });
    return createResult(200, {
      success: true,
      data: result.groups.map(serializePublicGroup),
      pagination: { page: result.page, limit: result.limit, total: result.total, pages: result.pages },
    });
  };

  const mine = async (principal, query = {}) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) {
      return createError(401, "Session expired.");
    }
    const page = parsePage(query.page, 1);
    const limit = parsePage(query.limit, 20, 100);
    const search = query.search === undefined ? undefined : typeof query.search === "string" ? query.search.trim() : null;
    const category = query.category === undefined ? undefined : typeof query.category === "string" ? query.category.trim() : null;
    if (page === null || limit === null || search === null || category === null ||
      (search !== undefined && search.length > 80) || (category !== undefined && (category.length < 2 || category.length > 64)) ||
      (page - 1) * limit > MAX_GROUP_DISCOVERY_OFFSET) {
      return createError(400, "Invalid group filters.");
    }
    const result = await repository.listMyGroups({ userId: principal.id, page, limit, search: search || undefined, category: category || undefined });
    return createResult(200, {
      success: true,
      data: result.groups.map(serializePublicGroup),
      pagination: { page: result.page, limit: result.limit, total: result.total, pages: result.pages },
    });
  };

  const getDetails = async (principal, groupId) => {
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const result = await repository.getPublicGroup({ groupId, userId: principal?.id });
    if (!result) return createError(404, "Group not found.");
    return createResult(200, {
      success: true,
      data: {
        ...serializePublicGroup(result.group),
        visibility: result.group.visibility,
        membership: result.ownMembership ? { status: result.ownMembership.status, createdAt: result.ownMembership.createdAt, updatedAt: result.ownMembership.updatedAt } : null,
        permissions: result.permissions ?? { isOwner: false, isMember: false, canViewMembers: false },
        ...(result.virtualAccount ? { virtualAccount: {
          balance: Number((result.virtualAccount.balanceCents / 100).toFixed(2)),
          currency: result.virtualAccount.currency,
          status: result.virtualAccount.status,
        } } : {}),
        ...(result.members ? { members: result.members.map((member) => ({ username: member.user?.username ?? null, joinedAt: member.createdAt })) } : {}),
      },
    });
  };

  const contribute = async (principal, groupId, payload, rawIdempotencyKey) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 1 || typeof payload.amount !== "number" || !Number.isFinite(payload.amount) || payload.amount <= 0 || !/^\d+(?:\.\d{1,2})?$/.test(String(payload.amount))) {
      return createError(400, "Enter a positive ZAR contribution with up to two decimal places.");
    }
    const amountCents = Math.round(payload.amount * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents < 1) return createError(400, "Contribution amount is invalid.");
    const idempotencyKey = parseIdempotencyKey(rawIdempotencyKey);
    if (!idempotencyKey) return createError(400, "A valid Idempotency-Key header is required.");
    if (!paystackGateway.isConfigured()) return createError(503, "Paystack test mode is not configured. No payment was started.");
    const paymentReference = `snpl-${groupId}-${randomUUID()}`;
    const result = await repository.createPendingContribution({ groupId, userId: principal.id, amountCents, idempotencyKey, paymentReference });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "ineligible") return createError(403, "Only verified, active users can contribute.");
    if (result?.kind === "not-member") return createError(403, "Only approved group members can contribute.");
    if (result?.kind === "target-reached") return createError(409, "This contribution would exceed the group target.");
    if (result?.kind === "conflict") return createError(409, "This Idempotency-Key was already used for a different contribution.");
    if (!result || !["created", "replayed"].includes(result.kind) || !result.contribution) throw new Error("Group test payment returned an invalid result.");
    if (result.contribution.status !== "PENDING") return createError(409, "This payment attempt is no longer active. Start a new test payment.");
    if (result.contribution.checkoutUrl) return serializePendingPayment(result.contribution, 200);
    if (result.kind === "replayed") return createError(409, "This test checkout is still being prepared. Retry shortly.");

    let callbackUrl;
    try {
      const frontendUrl = new URL(process.env.FRONTEND_URL?.trim() || DEFAULT_FRONTEND_ORIGIN);
      if (frontendUrl.protocol !== "https:" || frontendUrl.username || frontendUrl.password) throw new Error("FRONTEND_URL must be HTTPS.");
      callbackUrl = new URL(`/groups/${encodeURIComponent(groupId)}`, frontendUrl);
      callbackUrl.searchParams.set("paystack", "test-return");
    } catch {
      await repository.failPaystackTestContribution({ contributionId: result.contribution._id });
      return createError(503, "The Paystack test return URL is not configured safely. No payment was started.");
    }

    try {
      const checkout = await paystackGateway.initializeTransaction({
        email: result.email,
        amountCents,
        currency: result.contribution.currency,
        reference: result.contribution.paymentReference,
        callbackUrl: callbackUrl.toString(),
        metadata: { snplGroupContribution: true, groupId, userId: principal.id },
      });
      const saved = await repository.saveContributionCheckout({ contributionId: result.contribution._id, authorizationUrl: checkout.authorizationUrl });
      if (!saved) throw new Error("Unable to persist Paystack test checkout.");
      return serializePendingPayment(saved, result.kind === "created" ? 202 : 200);
    } catch (error) {
      await repository.failPaystackTestContribution({ contributionId: result.contribution._id });
      logger.error("Paystack test transaction initialization failed", { errorCode: error?.code ?? "PAYSTACK_INITIALIZATION_FAILED" });
      return createError(502, "Unable to start the Paystack test checkout. No group balance was changed.");
    }
  };

  const verifyContribution = async (principal, groupId, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 1 || typeof payload.reference !== "string" || !/^[A-Za-z0-9.=\-]{12,100}$/.test(payload.reference)) {
      return createError(400, "A valid Paystack test reference is required.");
    }
    if (!paystackGateway.isConfigured()) return createError(503, "Paystack test mode is not configured.");
    const result = await repository.getContributionForVerification({ groupId, userId: principal.id, paymentReference: payload.reference });
    if (result?.kind === "not-found") return createError(404, "Test payment was not found for this account.");
    if (result?.kind === "completed") return serializeVerifiedPayment(result, 200);
    if (result?.kind === "failed") return serializeVerifiedPayment(result, 200);
    if (result?.kind !== "pending" || !result.contribution) throw new Error("Group test payment returned an invalid verification result.");

    let providerPayment;
    try {
      providerPayment = await paystackGateway.verifyTransaction(payload.reference);
    } catch (error) {
      logger.error("Paystack test transaction verification failed", { errorCode: error?.code ?? "PAYSTACK_VERIFICATION_FAILED" });
      return createError(502, "Unable to verify the Paystack test payment. Try again shortly.");
    }

    if (["pending", "ongoing", "processing", "queued"].includes(providerPayment.status)) {
      return serializeVerifiedPayment({ kind: "pending", contribution: result.contribution }, 202);
    }
    if (["failed", "abandoned", "reversed"].includes(providerPayment.status)) {
      const failed = await repository.failPaystackTestContribution({ contributionId: result.contribution._id });
      return serializeVerifiedPayment({ ...failed, contribution: failed?.contribution ?? result.contribution }, 200);
    }
    if (providerPayment.status !== "success") return serializeVerifiedPayment({ kind: "pending", contribution: result.contribution }, 202);
    let metadata = providerPayment.metadata ?? {};
    if (typeof metadata === "string") {
      try { metadata = JSON.parse(metadata); } catch { metadata = {}; }
    }
    const verified = providerPayment.reference === payload.reference &&
      providerPayment.amount === result.contribution.amountCents &&
      providerPayment.currency === result.contribution.currency &&
      metadata.snplGroupContribution === true &&
      String(metadata.groupId) === String(groupId) &&
      String(metadata.userId) === String(principal.id);
    if (!verified) {
      logger.error("Paystack test transaction did not match the pending contribution", { groupId, userId: principal.id });
      return createError(409, "The Paystack test payment details could not be matched. The group balance was not changed.");
    }
    const completed = await repository.completePaystackTestContribution({ contributionId: result.contribution._id });
    if (completed?.kind === "target-reached") return createError(409, "The group target was reached before this test payment was verified. The group balance was not changed.");
    if (!completed || !["completed", "replayed"].includes(completed.kind)) return createError(409, "This payment attempt is no longer available for verification.");
    return serializeVerifiedPayment(completed, 200);
  };

  const serializePendingPayment = (contribution, statusCode) => createResult(statusCode, {
      success: true,
      data: {
        id: String(contribution._id),
        amount: Number((contribution.amountCents / 100).toFixed(2)),
        currency: contribution.currency,
        status: contribution.status,
        mode: "PAYSTACK_TEST",
        reference: contribution.paymentReference,
        authorizationUrl: contribution.checkoutUrl,
      },
    });

  const serializeVerifiedPayment = (result, statusCode) => createResult(statusCode, {
    success: true,
    data: {
      id: String(result.contribution._id),
      amount: Number((result.contribution.amountCents / 100).toFixed(2)),
      currency: result.contribution.currency,
      status: result.contribution.status,
      mode: "PAYSTACK_TEST",
      balance: result.balanceCents === undefined ? undefined : Number((result.balanceCents / 100).toFixed(2)),
    },
  });

  const searchInviteCandidates = async (principal, groupId, query = {}) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const search = query.search;
    if (typeof search !== "string" || search.trim().length < 2 || search.trim().length > 40) return createError(400, "Search must contain 2 to 40 characters.");
    const result = await repository.searchInviteCandidates({ groupId, inviterId: principal.id, search: search.trim() });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "not-member") return createError(403, "Only approved group members can invite users.");
    return createResult(200, { success: true, data: result.candidates });
  };

  const inviteUser = async (principal, groupId, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 1 || !parseGroupId(payload.userId)) return createError(400, "A valid SNPL user is required.");
    const token = randomBytes(32).toString("base64url");
    const result = await repository.createInvitation({
      groupId,
      inviterId: principal.id,
      inviteeId: payload.userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      tokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "not-member") return createError(403, "Only approved group members can invite users.");
    if (result?.kind === "ineligible-inviter") return createError(403, "Only verified, active users can invite members.");
    if (result?.kind === "ineligible-invitee") return createError(404, "Verified SNPL user not found.");
    if (result?.kind === "self") return createError(409, "You cannot invite yourself.");
    if (result?.kind === "already-member") return createError(409, "That user is already a group member.");
    if (result?.kind === "membership-pending") return createError(409, "That user already has an active membership request.");
    if (result?.kind === "duplicate") return createError(409, "That user already has a pending invitation.");
    if (!result || result.kind !== "created" || !result.invitation) throw new Error("Group invitation returned an invalid result.");

    let emailStatus = "SENT";
    try {
      const frontendUrl = new URL(process.env.FRONTEND_URL?.trim() || DEFAULT_FRONTEND_ORIGIN);
      if (frontendUrl.protocol !== "https:" || frontendUrl.username || frontendUrl.password) throw new Error("FRONTEND_URL must be a valid HTTPS URL.");
      const makeActionUrl = (decision) => {
        const actionUrl = new URL(`/groups/invitations/${result.invitation._id}`, frontendUrl.origin);
        actionUrl.hash = new URLSearchParams({ token, decision }).toString();
        return actionUrl.toString();
      };
      await sendInvitationEmail({
        to: result.invitee.email,
        username: result.invitee.username,
        inviterName: result.inviter.username,
        groupName: result.group.name,
        acceptUrl: makeActionUrl("ACCEPTED"),
        rejectUrl: makeActionUrl("REJECTED"),
      });
    } catch (error) {
      emailStatus = "FAILED";
      logger.error("Group invitation email delivery failed", {
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorCode: typeof error?.code === "string" ? error.code : undefined,
      });
    }
    try {
      await repository.updateInvitationEmailStatus({ invitationId: result.invitation._id, emailStatus });
    } catch (error) {
      logger.error("Group invitation email status update failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }

    return createResult(201, {
      success: true,
      data: { id: String(result.invitation._id), status: "PENDING", emailStatus },
      message: emailStatus === "SENT" ? "Invitation sent by email and in-app notification." : "In-app invitation sent. Email delivery failed; the user can still respond in SNPL PORT.",
    });
  };

  const respondToInvitation = async (principal, invitationId, payload) => {
    if (!parseGroupId(invitationId)) return createError(400, "Invalid invitation ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some((key) => !["decision", "token"].includes(key)) || !["ACCEPTED", "REJECTED"].includes(payload.decision)) return createError(400, "Decision must be ACCEPTED or REJECTED.");
    const token = payload.token;
    if (token !== undefined && (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))) return createError(400, "Invitation token is invalid.");
    const userId = principal && ["user", "admin"].includes(principal.role) && mongoose.isObjectIdOrHexString(principal.id) ? principal.id : null;
    if (!userId && !token) return createError(401, "Sign in or use the invitation email link to respond.");
    const tokenHash = token ? createHash("sha256").update(token).digest("hex") : undefined;
    const result = await repository.respondToInvitation({ invitationId, userId, tokenHash, decision: payload.decision });
    if (result?.kind === "not-found") return createError(404, "Invitation or group not found.");
    if (result?.kind === "forbidden") return createError(403, "This invitation belongs to another SNPL account.");
    if (result?.kind === "invalid-token") return createError(403, "Invitation link is invalid.");
    if (result?.kind === "unauthorized") return createError(401, "Sign in or use the invitation email link to respond.");
    if (result?.kind === "expired") return createError(410, "This invitation has expired.");
    if (result?.kind === "full") return createError(409, "This group has reached its member limit. The invitation remains available if a place opens later.");
    if (result?.kind === "invalid-transition") return createError(409, "This invitation has already been answered.");
    if (!result || !["updated", "replayed"].includes(result.kind)) throw new Error("Group invitation response returned an invalid result.");
    return createResult(200, {
      success: true,
      data: {
        id: result.invitationId,
        groupId: result.groupId,
        status: result.status ?? payload.decision,
        membershipStatus: result.membershipStatus ?? (payload.decision === "ACCEPTED" ? "APPROVED" : null),
      },
      message: payload.decision === "ACCEPTED" ? "Invitation accepted. You’re now a member of the group." : "Invitation declined.",
    });
  };

  const requestToJoin = async (principal, groupId) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const result = await repository.requestMembership({ groupId, userId: principal.id });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "ineligible") return createError(403, "Only verified, active users can request membership.");
    if (result?.kind === "owner") return createError(409, "Group owners are already members.");
    if (result?.kind === "duplicate") return createError(409, `A current ${result.membership?.status?.toLowerCase() ?? "membership"} request already exists.`);
    return createResult(201, { success: true, data: { id: String(result.membership._id), status: result.membership.status, createdAt: result.membership.createdAt } });
  };

  const getMembershipRequests = async (principal, groupId) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const result = await repository.listMembershipRequests({ groupId, ownerId: principal.id });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "forbidden") return createError(403, "Only the group owner can review membership requests.");
    return createResult(200, { success: true, data: result.requests.map((request) => ({
      id: String(request._id), status: request.status, createdAt: request.createdAt,
      user: request.user ? { username: request.user.username } : null,
    })) });
  };

  const decideRequest = async (principal, groupId, requestId, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId) || !parseGroupId(requestId)) return createError(400, "Invalid group or request ID.");
    const decision = payload?.decision;
    if (!payload || Object.keys(payload).length !== 1 || !["APPROVED", "REJECTED"].includes(decision)) return createError(400, "Decision must be APPROVED or REJECTED.");
    const result = await repository.decideMembership({ groupId, requestId, ownerId: principal.id, decision });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "request-not-found") return createError(404, "Membership request not found.");
    if (result?.kind === "forbidden") return createError(403, "Only the group owner can review membership requests.");
    if (result?.kind === "group-closing") return createError(409, "Membership changes are paused while the group deletion request is open.");
    if (result?.kind === "full") return createError(409, "Group has reached its member capacity.");
    if (result?.kind === "invalid-transition") return createError(409, "Membership request has already been decided.");
    return createResult(200, { success: true, data: { id: String(result.membership._id), status: result.membership.status } });
  };

  const serializeGroupDeletionRequest = (request) => ({
    id: String(request._id),
    groupId: String(request.group),
    groupName: request.groupName,
    status: request.status,
    totalAmount: Number((request.totalAmountCents / 100).toFixed(2)),
    currency: "ZAR",
    members: request.memberVotes.map((vote) => ({
      userId: String(vote.user),
      username: vote.username,
      contributionAmount: Number((vote.contributionAmountCents / 100).toFixed(2)),
      status: vote.status,
      ...(vote.status === "DECLINED" ? { canResend: true } : {}),
    })),
  });

  const startDeletionRequest = async (principal, groupId) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const details = await repository.getPublicGroup({ groupId, userId: principal.id });
    if (!details) return createError(404, "Group not found.");
    if (!details.permissions.isOwner) return createError(403, "Only the group owner can request group deletion.");
    if ((details.virtualAccount?.balance ?? 0) > 0 && !paystackGateway.isConfigured()) return createError(503, "Paystack TEST mode is required to reimburse this group's contributions.");
    const result = await repository.startGroupDeletionRequest({ groupId, ownerId: principal.id });
    if (result?.kind === "not-found") return createError(404, "Group not found.");
    if (result?.kind === "already-requested") return createError(409, "A deletion request already exists for this group.");
    if (result?.kind === "account-missing" || result?.kind === "balance-mismatch" || result?.kind === "owner-membership-missing") return createError(409, "Group account or contribution records need review before deletion.");
    if (result?.kind === "payments-pending") return createError(409, "A Paystack TEST payment is still processing. Verify it before requesting deletion.");
    if (result?.kind === "deleted") return createResult(200, { success: true, data: { status: "COMPLETED" }, message: "Group deleted." });
    if (result?.kind !== "created") throw new Error("Group deletion request returned an invalid result.");
    return createResult(202, { success: true, data: serializeGroupDeletionRequest(result.request), message: "Deletion request sent to group members. The group will be deleted after everyone accepts and all refunds are processed." });
  };

  const decideDeletionRequest = async (principal, requestId, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(requestId)) return createError(400, "Invalid deletion request ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 1 || !["ACCEPTED", "DECLINED"].includes(payload.decision)) return createError(400, "Decision must be ACCEPTED or DECLINED.");
    const result = await repository.decideGroupDeletionRequest({ requestId, userId: principal.id, decision: payload.decision });
    if (result?.kind === "not-found") return createError(404, "Group deletion request not found.");
    if (result?.kind === "forbidden") return createError(403, "Only an invited group member can respond to this deletion request.");
    if (result?.kind === "invalid-transition") return createError(409, "This deletion request is no longer awaiting your response.");
    if (!result || !["updated", "replayed"].includes(result.kind)) throw new Error("Group deletion decision returned an invalid result.");
    const declined = result.request.memberVotes.some((vote) => vote.status === "DECLINED");
    return createResult(200, {
      success: true,
      data: serializeGroupDeletionRequest(result.request),
      message: payload.decision === "DECLINED"
        ? "Deletion is paused. The owner can send you the request again."
        : result.request.status === "REFUNDING"
          ? "Accepted. Paystack TEST refunds are being processed; the group will be deleted after they are confirmed."
          : declined
            ? "Accepted. The request remains paused until the declined member accepts a resent request."
            : "Accepted. Waiting for the remaining members.",
    });
  };

  const getDeletionRequest = async (principal, groupId) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId)) return createError(400, "Invalid group ID.");
    const result = await repository.getGroupDeletionRequest({ groupId, ownerId: principal.id });
    if (result?.kind === "not-found") return createError(404, "Group deletion request not found.");
    return createResult(200, { success: true, data: serializeGroupDeletionRequest(result.request) });
  };

  const resendDeletionRequest = async (principal, groupId, requestId, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId) || !parseGroupId(requestId)) return createError(400, "Invalid group or deletion request ID.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 1 || !parseGroupId(payload.memberId)) return createError(400, "A valid declined member is required.");
    const result = await repository.resendGroupDeletionRequest({ groupId, requestId, ownerId: principal.id, memberId: payload.memberId });
    if (result?.kind === "not-found") return createError(404, "Group deletion request not found.");
    if (result?.kind === "invalid-transition") return createError(409, "The deletion request is not paused for a declined member.");
    if (result?.kind === "member-not-declined") return createError(409, "Only a member who declined can receive the request again.");
    return createResult(200, { success: true, data: serializeGroupDeletionRequest(result.request), message: "Deletion request sent again to the member." });
  };

  const retryDeletionRefunds = async (principal, groupId, requestId) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !mongoose.isObjectIdOrHexString(principal.id)) return createError(401, "Session expired.");
    if (!parseGroupId(groupId) || !parseGroupId(requestId)) return createError(400, "Invalid group or deletion request ID.");
    if (!paystackGateway.isConfigured()) return createError(503, "Paystack TEST mode is not configured.");
    const result = await repository.retryGroupDeletionRefunds({ groupId, requestId, ownerId: principal.id });
    if (result?.kind === "not-found") return createError(404, "Failed group refund request not found.");
    if (result?.kind === "invalid-transition") return createError(409, "There are no failed refunds to retry.");
    if (result?.kind === "unavailable") return createError(409, "A failed refund cannot be safely retried. Contact support.");
    return createResult(202, { success: true, data: serializeGroupDeletionRequest(result.request), message: "Failed Paystack TEST refunds are being retried." });
  };

  const processGroupDeletionRefunds = async () => {
    const requests = await repository.listGroupDeletionRefundWork();
    for (const request of requests) {
      for (const refund of request.contributionRefunds.filter((entry) => ["NOT_STARTED", "PENDING"].includes(entry.status))) {
        try {
          let providerRefund;
          if (refund.status === "NOT_STARTED") {
            try {
              providerRefund = await paystackGateway.createRefund({
                transactionReference: refund.paymentReference,
                amountCents: refund.amountCents,
                currency: "ZAR",
                reference: refund.refundReference,
              });
            } catch {
              providerRefund = await paystackGateway.getRefundByReference(refund.refundReference);
              if (!providerRefund) throw new Error("Paystack refund creation could not be confirmed.");
            }
          } else {
            providerRefund = await paystackGateway.getRefundByReference(refund.refundReference);
          }
          if (!providerRefund) continue;
          const providerStatus = String(providerRefund.status ?? "").toLowerCase();
          const status = providerStatus === "processed" ? "PROCESSED" : ["pending", "processing"].includes(providerStatus) ? "PENDING" : "FAILED";
          await repository.updateGroupDeletionRefundStatus({ requestId: request._id, contributionId: refund.contribution, status });
        } catch (error) {
          logger.error("Paystack TEST reimbursement could not be confirmed", { errorCode: error?.code ?? "PAYSTACK_REFUND_FAILED" });
          await repository.updateGroupDeletionRefundStatus({ requestId: request._id, contributionId: refund.contribution, status: "FAILED" });
        }
      }

      const receipts = await repository.listGroupDeletionReceipts({ requestId: request._id });
      for (const receipt of receipts) {
        if (!receipt.email) {
          logger.error("Group reimbursement receipt has no recipient email", { userId: receipt.userId });
          continue;
        }
        try {
          await sendRefundReceiptEmail({
            to: receipt.email,
            username: receipt.username,
            groupName: receipt.groupName,
            amount: Number((receipt.amountCents / 100).toFixed(2)),
            currency: "ZAR",
            refundReference: receipt.refundReference,
            simulated: receipt.simulated,
          });
          await repository.markGroupDeletionReceiptSent({ requestId: request._id, userId: receipt.userId });
        } catch (error) {
          logger.error("Group reimbursement receipt delivery failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
        }
      }
      await repository.completeGroupDeletion({ requestId: request._id });
    }
  };

  return { create, discover, mine, getDetails, contribute, verifyContribution, searchInviteCandidates, inviteUser, respondToInvitation, requestToJoin, getMembershipRequests, decideRequest, startDeletionRequest, decideDeletionRequest, getDeletionRequest, resendDeletionRequest, retryDeletionRefunds, processGroupDeletionRefunds };
};

export const groupService = createGroupService();
export const createGroup = (...args) => groupService.create(...args);
export const processGroupDeletionRefunds = (...args) => groupService.processGroupDeletionRefunds(...args);
