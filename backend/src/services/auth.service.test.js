import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import bcrypt from "bcrypt";
import { Session } from "../models/session.model.js";
import { User } from "../models/user.model.js";
import { forgotPassword, resetPassword } from "./auth.service.js";

test("password reset email failures keep the response generic and allow retry", async () => {
  const originalFindOne = User.findOne;
  const originalConsoleError = console.error;
  const email = "member@example.test";
  const user = {
    email,
    username: "member",
    resetPasswordToken: undefined,
    resetPasswordExpires: undefined,
    saveCount: 0,
    async save() {
      this.saveCount += 1;
      return this;
    },
  };
  const logEntries = [];
  const sentResetUrls = [];

  User.findOne = async (query) => query.email === email ? user : null;
  console.error = (...args) => logEntries.push(args);

  try {
    const unknownAccountResult = await forgotPassword(
      "unknown@example.test",
      async () => {
        throw new Error("Email should not be sent for unknown accounts");
      },
    );
    const failedDeliveryResult = await forgotPassword(email, async () => {
      throw new Error("Provider response contains sensitive details");
    });

    assert.deepEqual(failedDeliveryResult, unknownAccountResult);
    assert.equal(failedDeliveryResult.statusCode, 200);
    assert.equal(
      failedDeliveryResult.payload.message,
      "If an account exists with that email, we'll try to send a password reset link. If it doesn't arrive, submit another request; only the newest link will work.",
    );
    assert.equal(user.saveCount, 1);
    assert.match(user.resetPasswordToken, /^[a-f0-9]{64}$/);
    assert.equal(logEntries.length, 1);
    assert.deepEqual(logEntries[0], ["Password reset email delivery failed", {
      provider: "brevo",
      errorType: "Error",
    }]);

    const failedTokenHash = user.resetPasswordToken;
    const retryResult = await forgotPassword(email, async ({ resetUrl }) => {
      sentResetUrls.push(resetUrl);
    });
    const retryToken = new URL(sentResetUrls[0]).pathname.split("/").at(-1);
    const retryTokenHash = crypto.createHash("sha256").update(retryToken).digest("hex");

    assert.deepEqual(retryResult, unknownAccountResult);
    assert.notEqual(retryTokenHash, failedTokenHash);
    assert.equal(user.resetPasswordToken, retryTokenHash);
    assert.equal(user.saveCount, 2);
  } finally {
    User.findOne = originalFindOne;
    console.error = originalConsoleError;
  }
});

test("successfully consumes the current link and stores a bcrypt hash after revoking sessions", async (t) => {
  const token = "a".repeat(64);
  const expectedHash = crypto.createHash("sha256").update(token).digest("hex");
  const calls = [];

  t.mock.method(User, "findOne", async (query) => {
    assert.equal(query.resetPasswordToken, expectedHash);
    return { _id: "user-1" };
  });
  t.mock.method(Session, "updateMany", async (filter, updates) => {
    assert.deepEqual(filter, { userId: "user-1", active: true });
    assert.equal(updates.active, false);
    assert.ok(updates.revokedAt instanceof Date);
    calls.push("revoke");
    return { modifiedCount: 2 };
  });
  t.mock.method(User, "updateOne", async (filter, update) => {
    assert.equal(filter._id, "user-1");
    assert.equal(filter.resetPasswordToken, expectedHash);
    assert.ok(filter.resetPasswordExpires.$gt instanceof Date);
    assert.equal(await bcrypt.compare("new-password", update.$set.password), true);
    assert.deepEqual(update.$unset, { resetPasswordToken: 1, resetPasswordExpires: 1 });
    calls.push("commit");
    return { modifiedCount: 1 };
  });

  const result = await resetPassword({ token, password: "new-password" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.success, true);
  assert.deepEqual(calls, ["revoke", "commit"]);
});

test("session revocation failure prevents the password update", async (t) => {
  t.mock.method(User, "findOne", async () => ({ _id: "user-1" }));
  t.mock.method(Session, "updateMany", async () => { throw new Error("Session store unavailable"); });
  const update = t.mock.method(User, "updateOne", async () => ({ modifiedCount: 1 }));

  await assert.rejects(
    resetPassword({ token: "a".repeat(64), password: "new-password" }),
    /Session store unavailable/,
  );
  assert.equal(update.mock.callCount(), 0);
});

test("a reset reports no success when the link is no longer current at commit", async (t) => {
  t.mock.method(User, "findOne", async () => ({ _id: "user-1" }));
  t.mock.method(Session, "updateMany", async () => ({ modifiedCount: 1 }));
  t.mock.method(User, "updateOne", async () => ({ modifiedCount: 0 }));

  const result = await resetPassword({ token: "a".repeat(64), password: "new-password" });
  assert.equal(result.statusCode, 400);
  assert.equal(result.payload.message, "Invalid or expired reset token.");
});

test("invalid reset tokens do not revoke sessions", async () => {
  const originalFindOne = User.findOne;
  const originalUpdateMany = Session.updateMany;
  let revokeCalled = false;

  User.findOne = async () => null;
  Session.updateMany = async () => {
    revokeCalled = true;
    return { modifiedCount: 0 };
  };

  try {
    const result = await resetPassword({
      token: "invalid-token",
      password: "new-password",
    });

    assert.equal(result.statusCode, 400);
    assert.equal(result.payload.message, "Invalid or expired reset token.");
    assert.equal(revokeCalled, false);
  } finally {
    User.findOne = originalFindOne;
    Session.updateMany = originalUpdateMany;
  }
});


test("malformed token types return a client error without using the user store", async (t) => {
  const read = t.mock.method(User, "findOne", async () => null);
  for (const token of [{ value: "a".repeat(64) }, ["a".repeat(64)], 42]) {
    const result = await resetPassword({ token, password: "new-password" });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(read.mock.callCount(), 0);
});

test("reset links default to the live Vercel frontend, not the API host", async (t) => {
  const originalFrontend = process.env.FRONTEND_URL;
  const originalApi = process.env.VITE_API_BASE_URL;
  delete process.env.FRONTEND_URL;
  process.env.VITE_API_BASE_URL = "https://api.example.test";
  t.after(() => {
    if (originalFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalFrontend;
    if (originalApi === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = originalApi;
  });
  t.mock.method(User, "findOne", async () => ({
    email: "member@example.test",
    username: "member",
    async save() { return this; },
  }));

  let destination;
  const result = await forgotPassword("member@example.test", async ({ resetUrl }) => {
    destination = new URL(resetUrl);
  });
  assert.equal(result.statusCode, 200);
  assert.equal(destination?.origin, "https://snplport.vercel.app");
  assert.match(destination?.pathname, /^\/reset-password\/[a-f0-9]{64}$/);
});
