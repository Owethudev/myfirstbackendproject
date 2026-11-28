import assert from "node:assert/strict";
import test from "node:test";
import {
  getSessionCookieOptions,
  readCookie,
  SESSION_COOKIE_NAME,
} from "./sessionCookies.js";

test("session cookie parsing handles multiple cookies and malformed escapes", () => {
  assert.equal(
    readCookie(`theme=dark; ${SESSION_COOKIE_NAME}=a.b-c_1`, SESSION_COOKIE_NAME),
    "a.b-c_1",
  );
  assert.equal(readCookie(`${SESSION_COOKIE_NAME}=%ZZ`, SESSION_COOKIE_NAME), null);
  assert.equal(readCookie("other=value", SESSION_COOKIE_NAME), null);
});

test("session cookies are HttpOnly and cross-site secure in production", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.deepEqual(getSessionCookieOptions(60_000), {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      path: "/",
      maxAge: 60_000,
    });
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
