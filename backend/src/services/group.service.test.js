import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { createGroupService } from "./group.service.js";

const ownerId = "507f1f77bcf86cd799439012";
const validPrincipal = { id: ownerId, role: "user" };
const validPayload = {
  name: "Claude Max December",
  description: "A group purchasing an AI subscription",
  category: "Subscriptions",
  targetAmount: 3000,
  maxMembers: 6,
};

const createdGroup = () => ({
  _id: new mongoose.Types.ObjectId(),
  groupReference: "group-reference",
  name: "Claude Max December",
  description: "A group purchasing an AI subscription",
  category: "Subscriptions",
  owner: new mongoose.Types.ObjectId(ownerId),
  targetAmountCents: 300000,
  currency: "ZAR",
  maxMembers: 6,
  currentMemberCount: 1,
  visibility: "PUBLIC",
  status: "ACTIVE",
  creationIdempotencyKey: "hidden-secret-key",
  creationRequestHash: "hidden-request-hash",
  createdAt: new Date("2026-12-02T12:00:00.000Z"),
  updatedAt: new Date("2026-12-02T12:00:00.000Z"),
  __v: 0,
});

const createdAccount = () => ({
  _id: new mongoose.Types.ObjectId(),
  group: new mongoose.Types.ObjectId(),
  accountReference: "account-reference",
  accountName: "Claude Max December Group Account",
  balanceCents: 0,
  currency: "ZAR",
  status: "ACTIVE",
  createdAt: new Date("2026-12-02T12:00:00.000Z"),
  updatedAt: new Date("2026-12-02T12:00:00.000Z"),
  __v: 0,
});

const createHarness = (result = { kind: "created", group: createdGroup(), account: createdAccount() }) => {
  const calls = [];
  const repository = {
    createGroupWithProvisioning: async (input) => {
      calls.push(input);
      return result;
    },
  };
  return { service: createGroupService({ repository }), calls };
};

test("create validates and normalizes group values and derives the owner from the session", async () => {
  const { service, calls } = createHarness();
  const result = await service.create(validPrincipal, validPayload, "create-group-0001");

  assert.equal(result.statusCode, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ownerId, ownerId);
  assert.equal(calls[0].group.targetAmountCents, 300000);
  assert.equal(calls[0].group.currency, "ZAR");
  assert.equal(calls[0].group.category, "Subscriptions");
  assert.equal(calls[0].accountName, "Claude Max December Group Account");
  assert.equal(calls[0].idempotencyKey, "create-group-0001");
  assert.match(calls[0].requestHash, /^[a-f0-9]{64}$/);
  assert.equal(result.payload.group.currentMemberCount, 1);
  assert.equal(result.payload.group.owner, ownerId);
  assert.equal(result.payload.account.balance, 0);
  assert.equal(result.payload.account.balanceCents, 0);
});

test("create requires an idempotency key and rejects mass-assigned protected fields", async () => {
  const { service, calls } = createHarness();
  assert.equal((await service.create(validPrincipal, validPayload)).statusCode, 400);
  assert.equal((await service.create(validPrincipal, { ...validPayload, owner: "forged" }, "create-group-0002")).statusCode, 400);
  assert.equal((await service.create(validPrincipal, { ...validPayload, status: "ACTIVE" }, "create-group-0003")).statusCode, 400);
  assert.equal((await service.create(validPrincipal, validPayload, "short")).statusCode, 400);
  assert.equal(calls.length, 0);
});

test("create rejects unauthenticated and unsupported principals before repository access", async () => {
  const { service, calls } = createHarness();
  assert.equal((await service.create(null, validPayload, "create-group-0001")).statusCode, 401);
  assert.equal((await service.create({ ...validPrincipal, id: "bad-id" }, validPayload, "create-group-0001")).statusCode, 401);
  assert.equal((await service.create({ ...validPrincipal, role: "guest" }, validPayload, "create-group-0001")).statusCode, 401);
  assert.equal(calls.length, 0);
});

test("create validates fields, currency, amount precision, and member capacity", async () => {
  const { service, calls } = createHarness();
  const invalidPayloads = [
    {},
    { ...validPayload, name: "x" },
    { ...validPayload, name: "x".repeat(81) },
    { ...validPayload, description: "x".repeat(2001) },
    { ...validPayload, category: " " },
    { ...validPayload, category: "x".repeat(65) },
    { ...validPayload, targetAmount: 0 },
    { ...validPayload, targetAmount: 1.001 },
    { ...validPayload, targetAmount: "3000" },
    { ...validPayload, currency: "USD" },
    { ...validPayload, maxMembers: 0 },
    { ...validPayload, maxMembers: 2.5 },
    { ...validPayload, maxMembers: Number.MAX_SAFE_INTEGER + 1 },
  ];

  for (const payload of invalidPayloads) {
    assert.equal((await service.create(validPrincipal, payload, "create-group-0001")).statusCode, 400);
  }
  assert.equal(calls.length, 0);
});

test("create returns a conflict when an idempotency key is reused for different content", async () => {
  const { service } = createHarness({ kind: "conflict" });
  const result = await service.create(validPrincipal, validPayload, "create-group-0001");
  assert.equal(result.statusCode, 409);
});

test("create returns only safe group and virtual-account fields", async () => {
  const { service } = createHarness();
  const result = await service.create(validPrincipal, validPayload, "create-group-0001");

  assert.equal(Object.hasOwn(result.payload.group, "creationIdempotencyKey"), false);
  assert.equal(Object.hasOwn(result.payload.group, "creationRequestHash"), false);
  assert.equal(Object.hasOwn(result.payload.group, "__v"), false);
  assert.equal(Object.hasOwn(result.payload.account, "group"), false);
  assert.equal(Object.hasOwn(result.payload.account, "__v"), false);
});

test("create rejects users who are no longer eligible", async () => {
  const { service } = createHarness({ kind: "ineligible" });
  const result = await service.create(validPrincipal, validPayload, "create-group-0001");
  assert.equal(result.statusCode, 403);
});
