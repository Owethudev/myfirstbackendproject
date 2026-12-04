import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { createNotificationRouter } from "./notification.route.js";

const listen = async (service, user) => {
  const app = express();
  app.use((req, _res, next) => { req.user = user; next(); });
  app.use("/api/v1/notifications", createNotificationRouter(service));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  return { server, request: (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init) };
};

test("notification endpoints require a session and pass only the server principal", async () => {
  const calls = [];
  const principal = { id: "507f1f77bcf86cd799439012", role: "user" };
  const service = {
    list: async (...args) => { calls.push(["list", ...args]); return { statusCode: 200, payload: { success: true, data: [] } }; },
    markRead: async (...args) => { calls.push(["read", ...args]); return { statusCode: 200, payload: { success: true } }; },
    markAllRead: async (...args) => { calls.push(["read-all", ...args]); return { statusCode: 200, payload: { success: true } }; },
  };
  const guestServer = await listen(service, null);
  const userServer = await listen(service, principal);

  try {
    assert.equal((await guestServer.request("/api/v1/notifications")).status, 401);
    assert.equal((await userServer.request("/api/v1/notifications")).status, 200);
    assert.equal((await guestServer.request("/api/v1/notifications/read", { method: "PATCH" })).status, 401);
    assert.equal((await userServer.request("/api/v1/notifications/read", { method: "PATCH" })).status, 200);
    assert.equal((await userServer.request("/api/v1/notifications/notification-1/read", { method: "PATCH" })).status, 200);
    assert.deepEqual(calls, [["list", principal], ["read-all", principal], ["read", principal, "notification-1"]]);
  } finally {
    await Promise.all([guestServer.server, userServer.server].map((server) => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))));
  }
});
