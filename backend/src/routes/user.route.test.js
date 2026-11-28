import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { User } from "../models/user.model.js";
import { Session } from "../models/session.model.js";
import userRouter from "./user.route.js";

const requestAs = async (principal, path) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = principal;
    req.session = principal ? { sessionId: "session-1" } : null;
    next();
  });
  app.use("/api/v1/users", userRouter);

  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");

    return await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: path.endsWith("/logout")
        ? "POST"
        : path.endsWith("/delete")
          ? "DELETE"
          : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: path.endsWith("/delete")
        ? JSON.stringify({ email: principal?.email ?? "target@example.test" })
        : "{}",
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
};

test("logout requires an authenticated user or admin", async () => {
  const response = await requestAs(null, "/api/v1/users/logout");

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    success: false,
    message: "Session expired.",
  });
});

test("login sets an HttpOnly session cookie without returning JWT credentials", async () => {
  const originalFindOne = User.findOne;
  const originalCreateSession = Session.create;
  User.findOne = async () => ({
    _id: "507f1f77bcf86cd799439011",
    username: "member",
    email: "member@example.test",
    role: "user",
    verified: true,
    suspended: false,
    comparePassword: async () => true,
  });
  Session.create = async (session) => session;

  const app = express();
  app.use(express.json());
  app.use("/api/v1/users", userRouter);
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/users/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "member@example.test", password: "password123" }),
    });
    const payload = await response.json();
    const cookie = response.headers.get("set-cookie") || "";

    assert.equal(response.status, 200);
    assert.equal(payload.user.username, "member");
    assert.equal(Object.hasOwn(payload, "token"), false);
    assert.equal(Object.hasOwn(payload, "sessionId"), false);
    assert.match(cookie, /snpl_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    User.findOne = originalFindOne;
    Session.create = originalCreateSession;
  }
});

test("logout revokes the session and clears the HttpOnly cookie", async () => {
  const originalFindOneAndUpdate = Session.findOneAndUpdate;
  Session.findOneAndUpdate = async () => ({ modifiedCount: 1 });

  try {
    const response = await requestAs(
      { id: "507f1f77bcf86cd799439011", role: "user" },
      "/api/v1/users/logout",
    );
    const cookie = response.headers.get("set-cookie") || "";

    assert.equal(response.status, 200);
    assert.match(cookie, /snpl_session=;/);
    assert.match(cookie, /Expires=Thu, 01 Jan 1970/i);
    assert.match(cookie, /HttpOnly/i);
  } finally {
    Session.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("profile update rejects unauthenticated and unsupported principals", async () => {
  const unauthenticatedResponse = await requestAs(null, "/api/v1/users/update");
  assert.equal(unauthenticatedResponse.status, 401);

  const guestResponse = await requestAs(
    { id: "guest-1", role: "guest" },
    "/api/v1/users/update",
  );
  assert.equal(guestResponse.status, 403);
});

test("the admin delete route rejects deleting the authenticated admin", async () => {
  const response = await requestAs(
    { id: "admin-1", email: "admin@example.test", role: "admin" },
    "/api/v1/users/delete",
  );

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    message: "Administrators cannot delete their own account",
  });
});
