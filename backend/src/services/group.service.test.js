import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
const createHashForTest = (value) => createHash("sha256").update(value).digest("hex");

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
  const contributionCalls = [];
  const repository = {
    createGroupWithProvisioning: async (input) => {
      calls.push(input);
      return result;
    },
    createContribution: async (input) => {
      contributionCalls.push(input);
      return {
        kind: "created",
        contribution: {
          _id: new mongoose.Types.ObjectId(),
          amountCents: input.amountCents,
          currency: "ZAR",
          status: "COMPLETED",
        },
        balanceCents: 1250,
      };
    },
  };
  return { service: createGroupService({ repository }), calls, contributionCalls };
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

test("contribute only accepts signed-in principals and safe mock amounts", async () => {
  const { service, contributionCalls } = createHarness();
  const groupId = new mongoose.Types.ObjectId().toString();
  assert.equal((await service.contribute(null, groupId, { amount: 12.5 }, "contribution-0001")).statusCode, 401);
  assert.equal((await service.contribute({ ...validPrincipal, role: "guest" }, groupId, { amount: 12.5 }, "contribution-0001")).statusCode, 401);
  for (const amount of [0, -1, "5", 1.005, Number.MAX_SAFE_INTEGER, NaN]) {
    assert.equal((await service.contribute(validPrincipal, groupId, { amount }, "contribution-0001")).statusCode, 400);
  }
  assert.equal((await service.contribute(validPrincipal, groupId, { amount: 1 }, "short")).statusCode, 400);
  assert.equal(contributionCalls.length, 0);
});

test("contribute sends integer cents and returns an explicitly mocked contribution", async () => {
  const { service, contributionCalls } = createHarness();
  const groupId = new mongoose.Types.ObjectId().toString();
  const result = await service.contribute(validPrincipal, groupId, { amount: 12.5 }, "contribution-0001");
  assert.equal(result.statusCode, 201);
  assert.equal(contributionCalls[0].groupId, groupId);
  assert.equal(contributionCalls[0].userId, ownerId);
  assert.equal(contributionCalls[0].amountCents, 1250);
  assert.equal(contributionCalls[0].idempotencyKey, "contribution-0001");
  assert.equal(result.payload.data.amount, 12.5);
  assert.equal(result.payload.data.balance, 12.5);
  assert.equal(result.payload.data.mode, "MOCK");
});

test("contribute maps member, target, and idempotency failures to safe API responses", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  for (const [repositoryResult, expectedStatus] of [
    [{ kind: "not-member" }, 403],
    [{ kind: "target-reached" }, 409],
    [{ kind: "conflict" }, 409],
  ]) {
    const repository = { createContribution: async () => repositoryResult };
    const service = createGroupService({ repository });
    assert.equal((await service.contribute(validPrincipal, groupId, { amount: 1 }, "contribution-0001")).statusCode, expectedStatus);
  }
});

test("invite search validates authenticated identity, group ID, and bounded username query", async () => {
  const calls = [];
  const repository = { searchInviteCandidates: async (input) => { calls.push(input); return { kind: "ok", candidates: [{ id: ownerId, username: "member" }] }; } };
  const service = createGroupService({ repository });
  const groupId = new mongoose.Types.ObjectId().toString();
  assert.equal((await service.searchInviteCandidates(null, groupId, { search: "an" })).statusCode, 401);
  assert.equal((await service.searchInviteCandidates(validPrincipal, "bad-id", { search: "an" })).statusCode, 400);
  assert.equal((await service.searchInviteCandidates(validPrincipal, groupId, { search: "x" })).statusCode, 400);
  assert.equal((await service.searchInviteCandidates(validPrincipal, groupId, { search: "z".repeat(41) })).statusCode, 400);
  const result = await service.searchInviteCandidates(validPrincipal, groupId, { search: "  jo  " });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(calls, [{ groupId, inviterId: ownerId, search: "jo" }]);
  assert.deepEqual(result.payload.data, [{ id: ownerId, username: "member" }]);
});

test("invite sends a secure token by email and returns only invitation status", async (t) => {
  const originalFrontendUrl = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://snplport.netlify.app";
  t.after(() => { if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = originalFrontendUrl; });
  const invitationId = new mongoose.Types.ObjectId();
  const groupId = new mongoose.Types.ObjectId().toString();
  const captured = { repo: null, email: null, emailStatus: null };
  const repository = {
    createInvitation: async (input) => {
      captured.repo = input;
      return { kind: "created", invitation: { _id: invitationId }, invitee: { id: ownerId, username: "invitee", email: "private@example.test" }, inviter: { username: "inviter" }, group: { id: groupId, name: "Walk club" } };
    },
    updateInvitationEmailStatus: async (input) => { captured.emailStatus = input.emailStatus; },
  };
  const service = createGroupService({ repository, sendInvitationEmail: async (input) => { captured.email = input; } });
  const result = await service.inviteUser(validPrincipal, groupId, { userId: ownerId });

  assert.equal(result.statusCode, 201);
  assert.equal(result.payload.data.emailStatus, "SENT");
  assert.equal(Object.hasOwn(result.payload.data, "token"), false);
  assert.match(captured.repo.tokenHash, /^[a-f0-9]{64}$/);
  assert.ok(captured.repo.tokenExpiresAt > new Date());
  assert.equal(captured.email.to, "private@example.test");
  const acceptUrl = new URL(captured.email.acceptUrl);
  const rejectUrl = new URL(captured.email.rejectUrl);
  const acceptParams = new URLSearchParams(acceptUrl.hash.slice(1));
  const rejectParams = new URLSearchParams(rejectUrl.hash.slice(1));
  assert.equal(acceptParams.get("decision"), "ACCEPTED");
  assert.equal(rejectParams.get("decision"), "REJECTED");
  assert.equal(createHashForTest(acceptParams.get("token")), captured.repo.tokenHash);
  assert.equal(rejectParams.get("token"), acceptParams.get("token"));
  assert.equal(captured.emailStatus, "SENT");
});

test("invitation email failures do not undo the in-app invitation", async (t) => {
  const originalFrontendUrl = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://snplport.netlify.app";
  t.after(() => { if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = originalFrontendUrl; });
  const logs = [];
  const repository = {
    createInvitation: async () => ({ kind: "created", invitation: { _id: new mongoose.Types.ObjectId() }, invitee: { username: "invitee", email: "private@example.test" }, inviter: { username: "inviter" }, group: { name: "Walk club" } }),
    updateInvitationEmailStatus: async ({ emailStatus }) => { logs.push(emailStatus); },
  };
  const service = createGroupService({ repository, sendInvitationEmail: async () => { throw Object.assign(new Error("provider private response"), { code: "BREVO_API_TIMEOUT" }); }, logger: { error: (...args) => logs.push(args) } });
  const result = await service.inviteUser(validPrincipal, new mongoose.Types.ObjectId().toString(), { userId: ownerId });
  assert.equal(result.statusCode, 201);
  assert.equal(result.payload.data.emailStatus, "FAILED");
  assert.match(result.payload.message, /in-app invitation sent/i);
  assert.deepEqual(logs[0], ["Group invitation email delivery failed", { errorType: "Error", errorCode: "BREVO_API_TIMEOUT" }]);
  assert.equal(logs[1], "FAILED");
});

test("invitation responses require the invitee session or a valid-format email token and hash tokens before lookup", async () => {
  const calls = [];
  const repository = { respondToInvitation: async (input) => { calls.push(input); return { kind: "updated", invitationId: input.invitationId, groupId: new mongoose.Types.ObjectId().toString(), status: input.decision, membershipStatus: input.decision === "ACCEPTED" ? "PENDING" : null }; } };
  const service = createGroupService({ repository });
  const invitationId = new mongoose.Types.ObjectId().toString();
  assert.equal((await service.respondToInvitation(null, invitationId, { decision: "ACCEPTED" })).statusCode, 401);
  const token = "t".repeat(43);
  const result = await service.respondToInvitation(null, invitationId, { decision: "ACCEPTED", token });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.data.membershipStatus, "PENDING");
  assert.equal(calls[0].userId, null);
  assert.match(calls[0].tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(calls[0].tokenHash, createHashForTest(token));
});
