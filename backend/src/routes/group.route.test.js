import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { paystackTestInitializeLimiter } from "../middleware/rateLimiter.middleware.js";
import { createGroupRouter } from "./group.route.js";

const startServer = async (service, principal) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = principal;
    next();
  });
  app.use("/api/v1/groups", createGroupRouter(service));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    request: (path, init) => fetch(`http://127.0.0.1:${address.port}${path}`, init),
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
};

const json = (body, key = "route-key-001") => ({
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Idempotency-Key": key,
  },
  body: JSON.stringify(body),
});

test("group route protects creation and passes the verified session identity", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const server = await startServer({
    create: async (...args) => {
      calls.push(args);
      return { statusCode: 201, payload: { success: true, group: { id: "group-1" } } };
    },
  }, principal);

  try {
    const body = { name: "Hiking Group", category: "Outdoors", targetAmount: 250, maxMembers: 8 };
    const response = await server.request("/api/v1/groups", json(body));
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { success: true, group: { id: "group-1" } });
    assert.deepEqual(calls, [[principal, body, "route-key-001"]]);
  } finally {
    await server.close();
  }
});

test("my groups route requires authentication and passes the verified principal", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const service = { mine: async (...args) => { calls.push(args); return { statusCode: 200, payload: { data: [] } }; } };
  const signedIn = await startServer(service, principal);
  const guest = await startServer(service, null);
  try {
    const response = await signedIn.request("/api/v1/groups/mine?page=2&search=walk");
    assert.equal(response.status, 200);
    assert.equal(calls[0][0], principal);
    assert.deepEqual({ ...calls[0][1] }, { page: "2", search: "walk" });
    assert.equal((await guest.request("/api/v1/groups/mine")).status, 401);
    assert.equal(calls.length, 1);
  } finally { await signedIn.close(); await guest.close(); }
});

test("Paystack test contribution route requires an eligible role and passes session identity", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const server = await startServer({
    contribute: async (...args) => {
      calls.push(args);
      return { statusCode: 202, payload: { success: true, mode: "PAYSTACK_TEST" } };
    },
    verifyContribution: async (...args) => { calls.push(["verify", ...args]); return { statusCode: 200, payload: { success: true } }; },
  }, principal);

  try {
    const response = await server.request("/api/v1/groups/group-1/contributions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "test-contribution-01" },
      body: JSON.stringify({ amount: 25 }),
    });
    assert.equal(response.status, 202);
    assert.deepEqual(calls, [[principal, "group-1", { amount: 25 }, "test-contribution-01"]]);
    assert.deepEqual(await response.json(), { success: true, mode: "PAYSTACK_TEST" });
    const verification = await server.request("/api/v1/groups/group-1/contributions/verify", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reference: "safe-reference" }),
    });
    assert.equal(verification.status, 200);
    assert.deepEqual(calls[1], ["verify", principal, "group-1", { reference: "safe-reference" }]);
  } finally {
    await server.close();
  }
});

test("Paystack test checkout initialization is rate limited before invoking the payment service", async () => {
  let calls = 0;
  paystackTestInitializeLimiter.resetKey("127.0.0.1");
  const server = await startServer({ contribute: async () => { calls += 1; return { statusCode: 202, payload: { success: true } }; } }, { id: "507f1f77bcf86cd799439012", role: "user" });
  try {
    const statuses = [];
    for (let index = 0; index < 11; index += 1) {
      const response = await server.request("/api/v1/groups/group-1/contributions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": `payment-limit-${index}-01` },
        body: JSON.stringify({ amount: 1 }),
      });
      statuses.push(response.status);
    }
    assert.equal(statuses.filter((status) => status === 202).length, 10);
    assert.equal(statuses.at(-1), 429);
    assert.equal(calls, 10);
  } finally {
    await server.close();
    paystackTestInitializeLimiter.resetKey("127.0.0.1");
  }
});

test("group invitation routes search members, send invitations, and accept email link decisions", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const service = {
    searchInviteCandidates: async (...args) => { calls.push(["search", args[0], args[1], { ...args[2] }]); return { statusCode: 200, payload: { data: [] } }; },
    inviteUser: async (...args) => { calls.push(["invite", ...args]); return { statusCode: 201, payload: { success: true } }; },
    respondToInvitation: async (...args) => { calls.push(["respond", ...args]); return { statusCode: 200, payload: { success: true } }; },
  };
  const server = await startServer(service, principal);

  try {
    assert.equal((await server.request("/api/v1/groups/group-1/invite-candidates?search=sa")).status, 200);
    assert.equal((await server.request("/api/v1/groups/group-1/invitations", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: "user-2" }),
    })).status, 201);
    assert.equal((await server.request("/api/v1/groups/invitations/invite-1/decision", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "ACCEPTED", token: "secret" }),
    })).status, 200);
    assert.deepEqual(calls, [
      ["search", principal, "group-1", { search: "sa" }],
      ["invite", principal, "group-1", { userId: "user-2" }],
      ["respond", principal, "invite-1", { decision: "ACCEPTED", token: "secret" }],
    ]);
  } finally {
    await server.close();
  }
});

test("group deletion routes pass the verified owner/member and explicit member decision", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const server = await startServer({
    startDeletionRequest: async (...args) => { calls.push(["start", ...args]); return { statusCode: 202, payload: { success: true } }; },
    getDeletionRequest: async (...args) => { calls.push(["get", ...args]); return { statusCode: 200, payload: { success: true } }; },
    decideDeletionRequest: async (...args) => { calls.push(["decide", ...args]); return { statusCode: 200, payload: { success: true } }; },
    resendDeletionRequest: async (...args) => { calls.push(["resend", ...args]); return { statusCode: 200, payload: { success: true } }; },
  }, principal);
  try {
    assert.equal((await server.request("/api/v1/groups/group-1/deletion-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 202);
    assert.equal((await server.request("/api/v1/groups/group-1/deletion-requests")).status, 200);
    assert.equal((await server.request("/api/v1/groups/deletion-requests/request-1/decision", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "ACCEPTED" }) })).status, 200);
    assert.equal((await server.request("/api/v1/groups/group-1/deletion-requests/request-1/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: "member-1" }) })).status, 200);
    assert.deepEqual(calls, [
      ["start", principal, "group-1"],
      ["get", principal, "group-1"],
      ["decide", principal, "request-1", { decision: "ACCEPTED" }],
      ["resend", principal, "group-1", "request-1", { memberId: "member-1" }],
    ]);
  } finally { await server.close(); }
});

test("group route rejects missing and unsupported roles before service access", async () => {
  let calls = 0;
  const service = { create: async () => { calls += 1; return { statusCode: 201, payload: {} }; } };

  for (const [principal, expectedStatus] of [[null, 401], [{ id: "guest", role: "guest" }, 403]]) {
    const server = await startServer(service, principal);
    try {
      const response = await server.request("/api/v1/groups", json({}));
      assert.equal(response.status, expectedStatus);
    } finally {
      await server.close();
    }
  }
  assert.equal(calls, 0);
});

test("default group route wires the complete service for public discovery and detail reads", async () => {
  const server = await startServer(undefined, null);

  try {
    const discovery = await server.request("/api/v1/groups?page=0");
    assert.equal(discovery.status, 400);
    assert.deepEqual(await discovery.json(), {
      message: "Invalid group discovery filters.",
    });

    const details = await server.request("/api/v1/groups/not-an-object-id");
    assert.equal(details.status, 400);
    assert.deepEqual(await details.json(), {
      message: "Invalid group ID.",
    });
  } finally {
    await server.close();
  }
});
