import assert from "node:assert/strict";
import test from "node:test";
import { User } from "../models/user.model.js";
import { Session } from "../models/session.model.js";
import {
  buildVerificationTokenExpiry,
  loginUser,
  logoutUser,
  registerUser,
  resolveProfileUpdateTargetId,
  deleteUser,
  updateUser,
} from "./user.service.js";

test("new verification tokens expire after 24 hours", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const expiry = buildVerificationTokenExpiry(createdAt);

  assert.equal(expiry.getTime() - createdAt.getTime(), 24 * 60 * 60 * 1000);
});

test("registration deletes the newly created account when verification email delivery fails", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const originalFindOneAndDelete = User.findOneAndDelete;
  const createdUsers = [];
  const deletedEmails = [];
  const loggedErrors = [];

  User.findOne = async () => null;
  User.create = async (payload) => {
    const user = { _id: "new-user-1", ...payload };
    createdUsers.push(user);
    return user;
  };
  User.findOneAndDelete = async (query) => {
    deletedEmails.push(query.email);
    return createdUsers.find((user) => user.email === query.email) ?? null;
  };

  try {
    const result = await registerUser(
      {
        username: "new-member",
        email: "New.Member@example.test",
        password: "password123",
      },
      async () => {
        throw new Error("Provider response leaked-secret");
      },
      { error: (...args) => loggedErrors.push(args) },
    );

    assert.equal(result.statusCode, 500);
    assert.equal(
      result.payload.message,
      "Account could not be created because the verification email could not be sent.",
    );
    assert.equal(Object.hasOwn(result.payload, "error"), false);
    assert.deepEqual(loggedErrors, [["Verification email delivery failed", {
      provider: "brevo",
      errorType: "Error",
    }]]);
    assert.deepEqual(deletedEmails, ["new.member@example.test"]);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
    User.findOneAndDelete = originalFindOneAndDelete;
  }
});

test("registration returns the same accepted response for duplicate and new addresses", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const existingUser = { _id: "existing-user", email: "member@example.test" };
  const newUser = { _id: "new-user", username: "member", email: "member@example.test" };
  const payload = {
    username: "member",
    email: "member@example.test",
    password: "password123",
  };

  try {
    User.findOne = async () => existingUser;
    let duplicateEmailSent = false;
    const duplicateResult = await registerUser(payload, async () => {
      duplicateEmailSent = true;
    });
    assert.equal(duplicateEmailSent, false);

    User.findOne = async () => null;
    User.create = async () => newUser;
    const newResult = await registerUser(payload, async () => undefined);

    assert.deepEqual(duplicateResult, newResult);
    assert.equal(duplicateResult.statusCode, 202);
    assert.equal(
      duplicateResult.payload.message,
      "Verification email sent. Please check your inbox.",
    );
    assert.equal(Object.hasOwn(duplicateResult.payload, "user"), false);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test("login returns the same generic response for unknown accounts and wrong passwords", async () => {
  const originalFindOne = User.findOne;
  const failures = [];
  try {
    User.findOne = async () => null;
    failures.push(await loginUser({ email: "unknown@example.test", password: "wrong" }));

    User.findOne = async () => ({
      comparePassword: async () => false,
      verified: true,
    });
    failures.push(await loginUser({ email: "known@example.test", password: "wrong" }));

    assert.deepEqual(failures[0], failures[1]);
    assert.deepEqual(failures[0], {
      statusCode: 401,
      payload: { message: "Invalid email or password." },
    });
  } finally {
    User.findOne = originalFindOne;
  }
});

test("successful login uses a concise welcome message", async () => {
  const originalFindOne = User.findOne;
  const originalCreateSession = Session.create;
  try {
    User.findOne = async () => ({
      _id: "507f1f77bcf86cd799439012",
      username: "maya",
      email: "maya@example.test",
      role: "user",
      verified: true,
      suspended: false,
      comparePassword: async () => true,
    });
    Session.create = async (payload) => payload;
    const result = await loginUser({ email: "maya@example.test", password: "correct-password" });
    assert.equal(result.statusCode, 200);
    assert.equal(result.payload.message, "Welcome back.");
    assert.equal(result.payload.user.username, "maya");
  } finally {
    User.findOne = originalFindOne;
    Session.create = originalCreateSession;
  }
});

test("login gives a verification hint only after the password is correct", async () => {
  const originalFindOne = User.findOne;
  try {
    User.findOne = async () => ({
      comparePassword: async () => true,
      verified: false,
    });

    const result = await loginUser({
      email: "unverified@example.test",
      password: "correct-password",
    });
    assert.equal(result.statusCode, 403);
    assert.equal(result.payload.message, "Please verify your email before logging in");
  } finally {
    User.findOne = originalFindOne;
  }
});

test("ordinary users can update only their own profile", () => {
  const principal = { id: "user-1", role: "user" };

  assert.equal(resolveProfileUpdateTargetId(principal, "user-1"), "user-1");
  assert.equal(resolveProfileUpdateTargetId(principal), "user-1");
  assert.equal(resolveProfileUpdateTargetId(principal, "user-2"), null);
});

test("admins retain the existing ability to select a profile target", () => {
  const principal = { id: "admin-1", role: "admin" };

  assert.equal(resolveProfileUpdateTargetId(principal, "user-2"), "user-2");
  assert.equal(resolveProfileUpdateTargetId(principal), "admin-1");
});

test("missing identity and unsupported roles cannot update profiles", () => {
  assert.equal(resolveProfileUpdateTargetId(null, "user-1"), null);
  assert.equal(resolveProfileUpdateTargetId({ role: "user" }, "user-1"), null);
  assert.equal(resolveProfileUpdateTargetId({ id: "user-1", role: "guest" }), null);
});

test("cross-account profile updates are denied before repository access", async () => {
  const result = await updateUser(
    { id: "user-1", role: "user" },
    { id: "user-2", username: "changed" },
  );

  assert.equal(result.statusCode, 403);
  assert.equal(result.payload.message, "You are not authorized to update this profile");
});

test("logout rejects requests without an authenticated session context", async () => {
  const result = await logoutUser("user-1", null, false);

  assert.equal(result.statusCode, 401);
  assert.equal(result.payload.message, "Session expired.");
});

test("admins cannot delete their own account, even with email case or whitespace changes", async () => {
  const originalFindOneAndDelete = User.findOneAndDelete;
  let deleteCalled = false;
  User.findOneAndDelete = async () => {
    deleteCalled = true;
    return { email: "admin@example.test" };
  };

  try {
    const result = await deleteUser(" Admin@Example.Test ", {
      id: "admin-1",
      email: "admin@example.test",
      role: "admin",
    });

    assert.equal(result.statusCode, 403);
    assert.equal(
      result.payload.message,
      "Administrators cannot delete their own account",
    );
    assert.equal(deleteCalled, false);
  } finally {
    User.findOneAndDelete = originalFindOneAndDelete;
  }
});

test("admins can still delete another account", async () => {
  const originalFindOneAndDelete = User.findOneAndDelete;
  let deletedEmail;
  User.findOneAndDelete = async (query) => {
    deletedEmail = query.email;
    return { email: query.email };
  };

  try {
    const result = await deleteUser("member@example.test", {
      id: "admin-1",
      email: "admin@example.test",
      role: "admin",
    });

    assert.equal(result.statusCode, 200);
    assert.equal(deletedEmail, "member@example.test");
  } finally {
    User.findOneAndDelete = originalFindOneAndDelete;
  }
});

test("profile updates require the actor's current password before changing credentials", async (t) => {
  const id = "507f1f77bcf86cd799439012";
  const user = {
    _id: id,
    username: "member",
    email: "member@example.test",
    comparePassword: async (value) => value === "current-password",
    save: async () => undefined,
  };
  const save = t.mock.method(user, "save");
  t.mock.method(User, "findById", async () => user);
  const principal = { id, role: "user" };

  assert.equal((await updateUser(principal, { email: "new@example.test" })).statusCode, 403);
  assert.equal((await updateUser(principal, { password: "new-password", currentPassword: "incorrect-password" })).statusCode, 403);
  assert.equal(save.mock.callCount(), 0);
  assert.equal((await updateUser(principal, { username: "new-username" })).statusCode, 200);
  assert.equal((await updateUser(principal, { email: "new@example.test", currentPassword: "current-password" })).statusCode, 200);
  assert.equal(user.email, "new@example.test");
});

test("changing a profile password invalidates active sessions and outstanding reset tokens", async (t) => {
  const id = "507f1f77bcf86cd799439012";
  const user = {
    _id: id,
    username: "member",
    email: "member@example.test",
    resetPasswordToken: "old-token",
    resetPasswordExpires: new Date(),
    comparePassword: async () => true,
    save: async () => undefined,
  };
  t.mock.method(User, "findById", async () => user);
  const revoke = t.mock.method(Session, "updateMany", async () => ({ modifiedCount: 1 }));
  const result = await updateUser({ id, role: "user" }, { password: "new-password", currentPassword: "current-password" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(revoke.mock.calls[0].arguments[0], { userId: id, active: true });
  assert.equal(user.resetPasswordToken, undefined);
  assert.equal(user.resetPasswordExpires, undefined);
  assert.equal(user.password, "new-password");
});
