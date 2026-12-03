import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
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

test("group mock contribution route requires an eligible role and passes session identity", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const server = await startServer({
    contribute: async (...args) => {
      calls.push(args);
      return { statusCode: 201, payload: { success: true, mode: "MOCK" } };
    },
  }, principal);

  try {
    const response = await server.request("/api/v1/groups/group-1/contributions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "mock-contribution-01" },
      body: JSON.stringify({ amount: 25 }),
    });
    assert.equal(response.status, 201);
    assert.deepEqual(calls, [[principal, "group-1", { amount: 25 }, "mock-contribution-01"]]);
    assert.deepEqual(await response.json(), { success: true, mode: "MOCK" });
  } finally {
    await server.close();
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
