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

const createHarness = (result = { kind: "created", group: createdGroup(), account: createdAccount() }, overrides = {}) => {
  const calls = [];
  const contributionCalls = [];
  const paymentCalls = [];
  const paymentReference = `snpl-${new mongoose.Types.ObjectId()}-${"a".repeat(32)}`;
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", mode: "PAYSTACK_TEST", paymentReference, checkoutUrl: null };
  const repository = {
    createGroupWithProvisioning: async (input) => {
      calls.push(input);
      return result;
    },
    createPendingContribution: async (input) => {
      contributionCalls.push(input);
      return { kind: "created", email: "member@example.test", contribution: { ...contribution, amountCents: input.amountCents, paymentReference: input.paymentReference } };
    },
    saveContributionCheckout: async ({ authorizationUrl }) => ({ ...contribution, checkoutUrl: authorizationUrl }),
    getContributionForVerification: async () => ({ kind: "pending", contribution }),
    completePaystackTestContribution: async ({ providerTransactionId }) => ({ kind: "completed", contribution: { ...contribution, status: "COMPLETED", providerTransactionId }, balanceCents: 1250 }),
    failPaystackTestContribution: async () => ({ kind: "failed", contribution: { ...contribution, status: "FAILED" } }),
    ...overrides.repository,
  };
  const paystackGateway = {
    isConfigured: () => true,
    initializeTransaction: async (input) => { paymentCalls.push(input); return { authorizationUrl: "https://checkout.paystack.com/test-checkout", accessCode: "test-access-code", reference: input.reference }; },
    verifyTransaction: async () => ({ id: 12345, status: "success", reference: paymentReference, amount: 1250, currency: "ZAR", metadata: { snplGroupContribution: true, groupId: paymentCalls[0]?.metadata.groupId, userId: ownerId } }),
    ...overrides.paystackGateway,
  };
  return { service: createGroupService({ repository, paystackGateway, logger: { error() {} } }), calls, contributionCalls, paymentCalls, contribution, paymentReference };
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

test("my groups requires a session and returns only serialized memberships from the repository", async () => {
  const calls = [];
  const group = createdGroup();
  const service = createGroupService({ repository: {
    listMyGroups: async (input) => { calls.push(input); return { groups: [group], total: 1, page: 1, limit: 12, pages: 1 }; },
  } });
  assert.equal((await service.mine(null)).statusCode, 401);
  assert.equal((await service.mine({ ...validPrincipal, id: "bad-id" })).statusCode, 401);
  assert.equal(calls.length, 0);
  const result = await service.mine(validPrincipal, { page: "1", limit: "12", search: "Claude" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(calls, [{ userId: ownerId, page: 1, limit: 12, search: "Claude", category: undefined }]);
  assert.equal(result.payload.data[0].id, String(group._id));
  assert.equal("ownerId" in result.payload.data[0], false);
});

test("my groups rejects invalid filters before repository access", async () => {
  let calls = 0;
  const service = createGroupService({ repository: { listMyGroups: async () => { calls += 1; return { groups: [], total: 0, page: 1, limit: 20, pages: 0 }; } } });
  assert.equal((await service.mine(validPrincipal, { limit: "0" })).statusCode, 400);
  assert.equal((await service.mine(validPrincipal, { category: "x" })).statusCode, 400);
  assert.equal(calls, 0);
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

test("contribute only accepts signed-in principals and safe ZAR amounts", async () => {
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

test("contribute initializes a Paystack test checkout with server-derived member and group metadata", async (t) => {
  const originalFrontendUrl = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://snplport.example.test";
  t.after(() => { if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = originalFrontendUrl; });
  const { service, contributionCalls, paymentCalls } = createHarness();
  const groupId = new mongoose.Types.ObjectId().toString();
  const result = await service.contribute(validPrincipal, groupId, { amount: 12.5 }, "contribution-0001");
  assert.equal(result.statusCode, 202);
  assert.equal(contributionCalls[0].groupId, groupId);
  assert.equal(contributionCalls[0].userId, ownerId);
  assert.equal(contributionCalls[0].amountCents, 1250);
  assert.equal(contributionCalls[0].idempotencyKey, "contribution-0001");
  assert.match(contributionCalls[0].paymentReference, /^snpl-[a-f0-9]{24}-[a-f0-9-]{36}$/);
  assert.equal(paymentCalls[0].email, "member@example.test");
  assert.equal(paymentCalls[0].amountCents, 1250);
  assert.equal(paymentCalls[0].currency, "ZAR");
  assert.equal(paymentCalls[0].callbackUrl, `https://snplport.example.test/groups/${groupId}?paystack=test-return`);
  assert.deepEqual(paymentCalls[0].metadata, { snplGroupContribution: true, groupId, userId: ownerId });
  assert.equal(result.payload.data.amount, 12.5);
  assert.equal(result.payload.data.status, "PENDING");
  assert.equal(result.payload.data.mode, "PAYSTACK_TEST");
  assert.equal(result.payload.data.authorizationUrl, "https://checkout.paystack.com/test-checkout");
});

test("contribute requires test credentials and maps member, target, and idempotency failures safely", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  for (const [repositoryResult, expectedStatus] of [
    [{ kind: "not-member" }, 403],
    [{ kind: "target-reached" }, 409],
    [{ kind: "conflict" }, 409],
  ]) {
    const repository = { createPendingContribution: async () => repositoryResult };
    const service = createGroupService({ repository, paystackGateway: { isConfigured: () => true, initializeTransaction: async () => ({ authorizationUrl: "https://checkout.paystack.com/test", reference: "reference" }) } });
    assert.equal((await service.contribute(validPrincipal, groupId, { amount: 1 }, "contribution-0001")).statusCode, expectedStatus);
  }
  let calls = 0;
  const disabledService = createGroupService({ repository: { createPendingContribution: async () => { calls += 1; } }, paystackGateway: { isConfigured: () => false } });
  const disabled = await disabledService.contribute(validPrincipal, groupId, { amount: 1 }, "contribution-0001");
  assert.equal(disabled.statusCode, 503);
  assert.equal(calls, 0);
});

test("Paystack initialization failure is logged without secrets and never updates the group balance", async (t) => {
  const originalFrontendUrl = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://snplport.example.test";
  t.after(() => { if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = originalFrontendUrl; });
  const logs = [];
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", mode: "PAYSTACK_TEST", paymentReference: "snpl-test-timeout-reference" };
  let failed = false;
  const safeService = createGroupService({
    repository: {
      createPendingContribution: async (input) => ({ kind: "created", email: "member@example.test", contribution: { ...contribution, paymentReference: input.paymentReference } }),
      failPaystackTestContribution: async ({ contributionId }) => { failed = contributionId === contribution._id; return { kind: "failed", contribution: { ...contribution, status: "FAILED" } }; },
      saveContributionCheckout: async () => null,
    },
    paystackGateway: { isConfigured: () => true, initializeTransaction: async () => { throw Object.assign(new Error("private provider response"), { code: "PAYSTACK_TIMEOUT" }); } },
    logger: { error: (...args) => logs.push(args) },
  });
  const response = await safeService.contribute(validPrincipal, new mongoose.Types.ObjectId().toString(), { amount: 12.5 }, "payment-timeout-001");
  assert.equal(response.statusCode, 502);
  assert.match(response.payload.message, /no group balance was changed/i);
  assert.equal(failed, true);
  assert.deepEqual(logs, [["Paystack test transaction initialization failed", { errorCode: "PAYSTACK_TIMEOUT" }]]);
});

test("verifyContribution credits only a Paystack-verified transaction that matches its owner, group, amount and currency", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  let completed = null;
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", paymentReference: "snpl-test-reference-123" };
  const repository = {
    getContributionForVerification: async (input) => {
      assert.deepEqual(input, { groupId, userId: ownerId, paymentReference: contribution.paymentReference });
      return { kind: "pending", contribution };
    },
    completePaystackTestContribution: async (input) => { completed = input; return { kind: "completed", contribution: { ...contribution, status: "COMPLETED" }, balanceCents: 1250 }; },
  };
  const gateway = { isConfigured: () => true, verifyTransaction: async () => ({ id: 789, status: "success", reference: contribution.paymentReference, amount: 1250, currency: "ZAR", metadata: { snplGroupContribution: true, groupId, userId: ownerId } }) };
  const service = createGroupService({ repository, paystackGateway: gateway });
  const response = await service.verifyContribution(validPrincipal, groupId, { reference: contribution.paymentReference });
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.data.status, "COMPLETED");
  assert.equal(response.payload.data.mode, "PAYSTACK_TEST");
  assert.equal(response.payload.data.balance, 12.5);
  assert.deepEqual(completed, { contributionId: contribution._id });
});

test("verifyContribution rejects provider amount, currency, reference and metadata mismatches without crediting", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", paymentReference: "snpl-test-reference-123" };
  let completeCalls = 0;
  const repository = { getContributionForVerification: async () => ({ kind: "pending", contribution }), completePaystackTestContribution: async () => { completeCalls += 1; } };
  const gateway = { isConfigured: () => true, verifyTransaction: async () => ({ id: 789, status: "success", reference: contribution.paymentReference, amount: 999, currency: "USD", metadata: { snplGroupContribution: true, groupId, userId: ownerId } }) };
  const service = createGroupService({ repository, paystackGateway: gateway, logger: { error() {} } });
  const response = await service.verifyContribution(validPrincipal, groupId, { reference: contribution.paymentReference });
  assert.equal(response.statusCode, 409);
  assert.equal(completeCalls, 0);
});

test("verifyContribution records declined sandbox payments as failed without changing the group balance", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", paymentReference: "snpl-test-reference-456" };
  let failCalls = 0;
  const repository = {
    getContributionForVerification: async () => ({ kind: "pending", contribution }),
    failPaystackTestContribution: async ({ contributionId }) => { failCalls += 1; assert.equal(contributionId, contribution._id); return { kind: "failed", contribution: { ...contribution, status: "FAILED" } }; },
    completePaystackTestContribution: async () => { throw new Error("declined payments must not be completed"); },
  };
  const service = createGroupService({ repository, paystackGateway: { isConfigured: () => true, verifyTransaction: async () => ({ status: "abandoned" }) } });
  const response = await service.verifyContribution(validPrincipal, groupId, { reference: contribution.paymentReference });
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.data.status, "FAILED");
  assert.equal(response.payload.data.balance, undefined);
  assert.equal(failCalls, 1);
});

test("verifyContribution leaves ongoing Paystack transactions pending for another verification attempt", async () => {
  const groupId = new mongoose.Types.ObjectId().toString();
  const contribution = { _id: new mongoose.Types.ObjectId(), amountCents: 1250, currency: "ZAR", status: "PENDING", paymentReference: "snpl-test-reference-789" };
  let failCalls = 0;
  const service = createGroupService({
    repository: {
      getContributionForVerification: async () => ({ kind: "pending", contribution }),
      failPaystackTestContribution: async () => { failCalls += 1; },
    },
    paystackGateway: { isConfigured: () => true, verifyTransaction: async () => ({ status: "ongoing" }) },
  });
  const response = await service.verifyContribution(validPrincipal, groupId, { reference: contribution.paymentReference });
  assert.equal(response.statusCode, 202);
  assert.equal(response.payload.data.status, "PENDING");
  assert.equal(response.payload.data.balance, undefined);
  assert.equal(failCalls, 0);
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

test("invitation acceptance immediately approves membership and requires the invitee session or a valid-format email token", async () => {
  const calls = [];
  const repository = { respondToInvitation: async (input) => { calls.push(input); return { kind: "updated", invitationId: input.invitationId, groupId: new mongoose.Types.ObjectId().toString(), status: input.decision, membershipStatus: input.decision === "ACCEPTED" ? "APPROVED" : null }; } };
  const service = createGroupService({ repository });
  const invitationId = new mongoose.Types.ObjectId().toString();
  assert.equal((await service.respondToInvitation(null, invitationId, { decision: "ACCEPTED" })).statusCode, 401);
  const token = "t".repeat(43);
  const result = await service.respondToInvitation(null, invitationId, { decision: "ACCEPTED", token });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.data.membershipStatus, "APPROVED");
  assert.match(result.payload.message, /now a member/i);
  assert.equal(calls[0].userId, null);
  assert.match(calls[0].tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(calls[0].tokenHash, createHashForTest(token));
});

test("invitation acceptance returns a capacity conflict without changing membership", async () => {
  const repository = { respondToInvitation: async () => ({ kind: "full" }) };
  const service = createGroupService({ repository });
  const result = await service.respondToInvitation(
    validPrincipal,
    new mongoose.Types.ObjectId().toString(),
    { decision: "ACCEPTED" },
  );
  assert.equal(result.statusCode, 409);
  assert.match(result.payload.message, /member limit/i);
});

test("owner may delete an empty group immediately, while non-owners cannot start deletion", async () => {
  const calls = [];
  const repository = {
    getPublicGroup: async ({ userId }) => ({ permissions: { isOwner: userId === ownerId }, virtualAccount: { balance: 0 } }),
    startGroupDeletionRequest: async (input) => { calls.push(input); return { kind: "deleted" }; },
  };
  const service = createGroupService({ repository, paystackGateway: { isConfigured: () => false } });
  const groupId = new mongoose.Types.ObjectId().toString();
  const denied = await service.startDeletionRequest({ ...validPrincipal, id: new mongoose.Types.ObjectId().toString() }, groupId);
  assert.equal(denied.statusCode, 403);
  const result = await service.startDeletionRequest(validPrincipal, groupId);
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.data.status, "COMPLETED");
  assert.deepEqual(calls, [{ groupId, ownerId }]);
});

test("positive-balance group deletion requires Paystack TEST configuration before requesting member votes", async () => {
  let starts = 0;
  const service = createGroupService({
    repository: {
      getPublicGroup: async () => ({ permissions: { isOwner: true }, virtualAccount: { balance: 12.5 } }),
      startGroupDeletionRequest: async () => { starts += 1; return { kind: "created", request: {} }; },
    },
    paystackGateway: { isConfigured: () => false },
  });
  const result = await service.startDeletionRequest(validPrincipal, new mongoose.Types.ObjectId().toString());
  assert.equal(result.statusCode, 503);
  assert.equal(starts, 0);
});

test("refund worker creates an idempotent Paystack TEST refund, waits for processing, emails receipts, then finalizes deletion", async () => {
  const calls = [];
  const requestId = new mongoose.Types.ObjectId();
  const work = [{
    _id: requestId,
    contributionRefunds: [{
      contribution: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), amountCents: 1250,
      mode: "PAYSTACK_TEST", paymentReference: "snpl-payment-reference-1", refundReference: "snpl-rf-contribution-1-1", status: "NOT_STARTED",
    }],
  }];
  const repository = {
    listGroupDeletionRefundWork: async () => work,
    updateGroupDeletionRefundStatus: async (input) => { calls.push(["refund", input]); },
    listGroupDeletionReceipts: async () => statusCalls > 0 ? [{ userId: "member-1", email: "member@example.test", username: "member", groupName: "AI Tools", amountCents: 1250, simulated: false, refundReference: "snpl-rf-contribution-1-1" }] : [],
    markGroupDeletionReceiptSent: async (input) => { calls.push(["receipt-sent", input]); },
    completeGroupDeletion: async (input) => { calls.push(["complete", input]); return { kind: "completed" }; },
  };
  let statusCalls = 0;
  const gateway = {
    createRefund: async (input) => { calls.push(["create-refund", input]); return { status: "pending" }; },
    getRefundByReference: async () => { statusCalls += 1; return { status: "processed" }; },
  };
  const sentReceipts = [];
  const service = createGroupService({ repository, paystackGateway: gateway, sendRefundReceiptEmail: async (input) => { sentReceipts.push(input); } });

  await service.processGroupDeletionRefunds();
  assert.deepEqual(calls.find(([kind]) => kind === "create-refund")[1], {
    transactionReference: "snpl-payment-reference-1", amountCents: 1250, currency: "ZAR", reference: "snpl-rf-contribution-1-1",
  });
  assert.deepEqual(calls.find(([kind]) => kind === "refund")[1], { requestId, contributionId: work[0].contributionRefunds[0].contribution, status: "PENDING" });
  assert.equal(sentReceipts.length, 0);
  assert.equal(statusCalls, 0);

  work[0].contributionRefunds[0].status = "PENDING";
  await service.processGroupDeletionRefunds();
  assert.equal(statusCalls, 1);
  assert.equal(sentReceipts.length, 1);
  assert.equal(sentReceipts[0].to, "member@example.test");
  assert.equal(sentReceipts[0].amount, 12.5);
  assert.ok(calls.some(([kind, input]) => kind === "refund" && input.status === "PROCESSED"));
  assert.ok(calls.some(([kind]) => kind === "complete"));
});
