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
