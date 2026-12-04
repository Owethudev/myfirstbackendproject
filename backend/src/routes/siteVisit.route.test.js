import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { createSiteVisitRouter } from "./siteVisit.route.js";

const listen = async (service, user) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  app.use("/api/v1/analytics", createSiteVisitRouter(service));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  return { server, request: (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init) };
};

const close = (server) => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));

test("anonymous page events are accepted while analytics summaries require an admin", async () => {
  const calls = [];
  const service = {
    record: async (...args) => { calls.push(["record", ...args]); return { statusCode: 202, payload: { success: true } }; },
    summary: async (...args) => { calls.push(["summary", ...args]); return { statusCode: 200, payload: { success: true, data: { totalVisits: 0 } } }; },
  };
  const guestServer = await listen(service, null);
  const userServer = await listen(service, { id: "user-1", role: "user" });
  const adminServer = await listen(service, { id: "admin-1", role: "admin" });

  try {
    const body = JSON.stringify({ page: "home", userId: "attacker", ipAddress: "203.0.113.4" });
    assert.equal((await guestServer.request("/api/v1/analytics/visits", { method: "POST", headers: { "Content-Type": "application/json" }, body })).status, 202);
    assert.equal((await guestServer.request("/api/v1/analytics/visits")).status, 401);
    assert.equal((await userServer.request("/api/v1/analytics/visits")).status, 403);
    assert.equal((await adminServer.request("/api/v1/analytics/visits")).status, 200);
    assert.deepEqual(calls, [["record", "home"], ["summary"]]);
  } finally {
    await Promise.all([guestServer.server, userServer.server, adminServer.server].map(close));
  }
});
