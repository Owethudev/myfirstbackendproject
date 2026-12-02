import assert from "node:assert/strict";
import test from "node:test";
import { createGroupController } from "./group.controller.js";

const response = () => ({ statusCode: null, payload: null, status(code) { this.statusCode = code; return this; }, json(payload) { this.payload = payload; return this; } });

test("group discovery and membership controllers pass only route/session data to their services", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const service = Object.fromEntries([
    ["discover", async (...args) => { calls.push(["discover", ...args]); return { statusCode: 200, payload: {} }; }],
    ["getDetails", async (...args) => { calls.push(["getDetails", ...args]); return { statusCode: 200, payload: {} }; }],
    ["requestToJoin", async (...args) => { calls.push(["requestToJoin", ...args]); return { statusCode: 201, payload: {} }; }],
    ["getMembershipRequests", async (...args) => { calls.push(["getMembershipRequests", ...args]); return { statusCode: 200, payload: {} }; }],
    ["decideRequest", async (...args) => { calls.push(["decideRequest", ...args]); return { statusCode: 200, payload: {} }; }],
  ]);
  const controller = createGroupController(service);
  const request = { user: principal, query: { page: "2" }, body: { decision: "APPROVED" }, params: { groupId: "group-id", requestId: "request-id" } };
  for (const action of ["discover", "details", "requestMembership", "listMembershipRequests", "decideMembership"]) {
    const res = response(); await controller[action](request, res); assert.ok(res.statusCode >= 200 && res.statusCode < 300);
  }
  assert.deepEqual(calls, [
    ["discover", request.query], ["getDetails", principal, "group-id"],
    ["requestToJoin", principal, "group-id"], ["getMembershipRequests", principal, "group-id"],
    ["decideRequest", principal, "group-id", "request-id", request.body],
  ]);
});
