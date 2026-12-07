import assert from "node:assert/strict";
import test from "node:test";
import { getJwtSecret, signAccessToken, verifyAccessToken } from "./auth.js";

test("isolated development uses one random secret for sign and verify, and production requires configuration", (t) => {
  const original = { nodeEnv: process.env.NODE_ENV, secret: process.env.JWT_SECRET };
  t.after(() => {
    for (const [key, value] of [["NODE_ENV", original.nodeEnv], ["JWT_SECRET", original.secret]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.NODE_ENV = "test";
  delete process.env.JWT_SECRET;
  const first = getJwtSecret();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(getJwtSecret(), first);
  const id = "507f1f77bcf86cd799439011";
  const payload = verifyAccessToken(signAccessToken({ id, role: "user" }, "test-session"));
  assert.equal(payload.id, id);
  assert.equal(payload.jti, "test-session");
  process.env.NODE_ENV = "production";
  assert.throws(() => getJwtSecret(), /must be configured/);
});
