import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { createGroupRouter } from "./group.route.js";

const serve = async ({ principal, service }) => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.user = principal ?? null; next(); });
  app.use("/api/v1/groups", createGroupRouter(service));
  const server = app.listen(0); await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  return { request: (path, init) => fetch(`http://127.0.0.1:${address.port}${path}`, init), close: () => new Promise((resolve, reject) => server.close((e) => e ? reject(e) : resolve())) };
};

test("group browsing and details are guest accessible; join requests require authentication", async () => {
  const calls = [];
  const service = {
    discover: async (query) => { calls.push(["discover", query]); return { statusCode: 200, payload: { success: true, data: [] } }; },
    getDetails: async (...args) => { calls.push(["details", ...args]); return { statusCode: 200, payload: { success: true, data: {} } }; },
    requestToJoin: async (...args) => { calls.push(["request", ...args]); return { statusCode: 201, payload: { success: true } }; },
  };
  const server = await serve({ service });
  try {
    assert.equal((await server.request("/api/v1/groups?page=2")).status, 200);
    assert.equal((await server.request("/api/v1/groups/507f1f77bcf86cd799439013")).status, 200);
    assert.equal((await server.request("/api/v1/groups/507f1f77bcf86cd799439013/membership-requests", { method: "POST" })).status, 401);
    assert.equal(calls.filter(([kind]) => kind === "discover").length, 1);
  } finally { await server.close(); }
});

test("authenticated join route passes server session identity and route group ID", async () => {
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const calls = [];
  const server = await serve({ principal, service: {
    requestToJoin: async (...args) => { calls.push(args); return { statusCode: 201, payload: { success: true } }; },
  } });
  try {
    const response = await server.request("/api/v1/groups/507f1f77bcf86cd799439013/membership-requests", { method: "POST" });
    assert.equal(response.status, 201);
    assert.deepEqual(calls, [[principal, "507f1f77bcf86cd799439013"]]);
  } finally { await server.close(); }
});
