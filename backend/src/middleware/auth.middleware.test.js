import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import test from "node:test";
import authMiddleware from "./auth.middleware.js";
import { resolveSessionCredential } from "./session.middleware.js";
import { SESSION_COOKIE_NAME } from "../utils/sessionCookies.js";
import { signAccessToken } from "../utils/auth.js";
import { User } from "../models/user.model.js";
import { Session } from "../models/session.model.js";

const createMockResponse = () => {
  const response = {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
    cookie(name, value, options) {
      this.sessionCookie = { name, value, options };
      return this;
    },
  };

  return response;
};

test("expired JWTs return a consistent 401 session-expired payload", async () => {
  const req = {
    headers: {
      authorization: `Bearer ${jwt.sign({ id: "user-1" }, process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex"), { expiresIn: -1 })}`,
    },
  };
  const res = createMockResponse();
  let nextCalled = false;

  await authMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.payload, { success: false, message: "Session expired." });
  assert.equal(nextCalled, false);
});

test("session middleware prefers the HttpOnly cookie and keeps bearer fallback for migration", () => {
  assert.deepEqual(
    resolveSessionCredential({
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=cookie-token`,
        authorization: "Bearer legacy-token",
      },
    }),
    { token: "cookie-token", source: "cookie" },
  );
  assert.deepEqual(
    resolveSessionCredential({
      headers: { authorization: "Bearer legacy-token" },
    }),
    { token: "legacy-token", source: "legacy-bearer" },
  );
});

test("cookie-authenticated requests resolve the active session and user", async () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const originalFindSession = Session.findOne;
  process.env.JWT_SECRET = "test-session-cookie-secret";
  const user = {
    _id: "507f1f77bcf86cd799439011",
    username: "member",
    email: "member@example.test",
    role: "user",
    suspended: false,
  };
  const session = {
    sessionId: "active-session",
    userId: user._id,
    active: true,
    expiresAt: new Date(Date.now() + 60_000),
  };
  User.findById = () => ({ select: async () => user });
  Session.findOne = async () => session;

  try {
    const token = signAccessToken(user, session.sessionId);
    const req = { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } };
    const res = createMockResponse();
    let nextCalled = false;

    await authMiddleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.user.id, user._id);
    assert.equal(req.user.role, "user");
    assert.equal(req.authSource, "cookie");
    assert.equal(req.session.sessionId, session.sessionId);

    const legacyReq = {
      headers: {
        authorization: `Bearer ${token}`,
      },
    };
    const legacyRes = createMockResponse();
    await authMiddleware(legacyReq, legacyRes, () => {});
    assert.equal(legacyReq.authSource, "legacy-bearer");
    assert.equal(legacyRes.sessionCookie.name, SESSION_COOKIE_NAME);
    assert.equal(legacyRes.sessionCookie.value, token);
    assert.ok(legacyRes.sessionCookie.options.maxAge > 0);
  } finally {
    User.findById = originalFindById;
    Session.findOne = originalFindSession;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
});
