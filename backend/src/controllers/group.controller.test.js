import assert from "node:assert/strict";
import test from "node:test";
import { createGroupController } from "./group.controller.js";

const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
const body = { name: "Hiking Group", category: "Outdoors", targetAmount: 250, maxMembers: 8 };

const makeResponse = () => ({
  statusCode: null,
  payload: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.payload = payload;
    return this;
  },
});

test("group controller passes only the session principal, request body, and idempotency key to the service", async () => {
  const calls = [];
  const controller = createGroupController({
    create: async (...args) => {
      calls.push(args);
      return { statusCode: 201, payload: { success: true } };
    },
  });
  const req = { user: principal, body, get: (name) => name === "Idempotency-Key" ? "controller-key-01" : undefined };
  const res = makeResponse();

  await controller.create(req, res);

  assert.deepEqual(calls, [[principal, body, "controller-key-01"]]);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.payload, { success: true });
});

test("group controller returns a generic error when provisioning throws", async () => {
  const controller = createGroupController({
    create: async () => { throw new Error("private database detail"); },
  });
  const res = makeResponse();

  await controller.create({ user: principal, body, get: () => "controller-key-01" }, res);

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.payload, { success: false, message: "Unable to create group." });
});

test("group controller passes only the session principal, route ID, payload, and idempotency key to Paystack test service", async () => {
  const calls = [];
  const controller = createGroupController({
    contribute: async (...args) => { calls.push(args); return { statusCode: 202, payload: { success: true, mode: "PAYSTACK_TEST" } }; },
  });
  const req = { user: principal, params: { groupId: "group-1" }, body: { amount: 25 }, get: (name) => name === "Idempotency-Key" ? "test-contribution-01" : undefined };
  const res = makeResponse();

  await controller.contribute(req, res);

  assert.deepEqual(calls, [[principal, "group-1", req.body, "test-contribution-01"]]);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.payload, { success: true, mode: "PAYSTACK_TEST" });
});

test("group controller derives Paystack test verification identity from the session", async () => {
  const calls = [];
  const controller = createGroupController({ verifyContribution: async (...args) => { calls.push(args); return { statusCode: 200, payload: { success: true } }; } });
  const req = { user: principal, params: { groupId: "group-1" }, body: { reference: "safe-reference" } };
  const res = makeResponse();
  await controller.verifyContribution(req, res);
  assert.deepEqual(calls, [[principal, "group-1", req.body]]);
  assert.equal(res.statusCode, 200);
});

test("group read failures log diagnostics while returning generic client errors", async (t) => {
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);
  t.after(() => { console.error = originalError; });
  const failure = Object.assign(new Error("MongoServerSelectionError: no primary available"), { code: "SERVER_SELECTION" });
  const controller = createGroupController({
    discover: async () => { throw failure; },
    getDetails: async () => { throw failure; },
  });
  const discoveryResponse = makeResponse();
  const detailResponse = makeResponse();

  await controller.discover({ query: {} }, discoveryResponse);
  await controller.details({ user: null, params: { groupId: "507f1f77bcf86cd799439012" } }, detailResponse);

  assert.deepEqual(logs, [
    ["Group discovery failed.", {
      errorName: "Error",
      errorCode: "SERVER_SELECTION",
      errorMessage: "MongoServerSelectionError: no primary available",
    }],
    ["Group detail lookup failed.", {
      errorName: "Error",
      errorCode: "SERVER_SELECTION",
      errorMessage: "MongoServerSelectionError: no primary available",
    }],
  ]);
  assert.equal(discoveryResponse.statusCode, 500);
  assert.deepEqual(discoveryResponse.payload, { success: false, message: "Unable to discover groups." });
  assert.equal(detailResponse.statusCode, 500);
  assert.deepEqual(detailResponse.payload, { success: false, message: "Unable to load group." });
});
