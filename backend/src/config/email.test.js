import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import test, { mock } from "node:test";
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email.js";

const captureEmailPayload = (t) => {
  let payload;
  const originalApiKey = process.env.API_MAIL_KEY;
  process.env.API_MAIL_KEY = "test-mail-key";
  mock.method(https, "request", (_options, onResponse) => {
    const request = new EventEmitter();
    request.write = (body) => {
      payload = JSON.parse(body);
    };
    request.end = () => {
      const response = new EventEmitter();
      response.statusCode = 200;
      onResponse(response);
      queueMicrotask(() => {
        response.emit("data", JSON.stringify({ accepted: true }));
        response.emit("end");
      });
    };
    return request;
  });
  t.after(() => {
    mock.restoreAll();
    if (originalApiKey === undefined) {
      delete process.env.API_MAIL_KEY;
    } else {
      process.env.API_MAIL_KEY = originalApiKey;
    }
  });
  return () => payload;
};

test("verification email escapes username and URL values in HTML contexts", async (t) => {
  const getPayload = captureEmailPayload(t);
  await sendVerificationEmail({
    to: "member@example.test",
    username: '<img src=x onerror="run()">',
    verificationUrl: 'https://example.test/verify?a="&b=1',
  });

  const html = getPayload().html;
  assert.match(html, /&lt;img src=x onerror=&quot;run\(\)&quot;&gt;/);
  assert.match(html, /href="https:\/\/example\.test\/verify\?a=&quot;&amp;b=1"/);
  assert.doesNotMatch(html, /<img src=x onerror=/);
});

test("password reset email escapes username and URL values in HTML contexts", async (t) => {
  const getPayload = captureEmailPayload(t);
  await sendPasswordResetEmail({
    to: "member@example.test",
    username: "<script>alert('x')</script>",
    resetUrl: "https://example.test/reset?token=a&next=b",
  });

  const html = getPayload().html;
  assert.match(html, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  assert.match(html, /href="https:\/\/example\.test\/reset\?token=a&amp;next=b"/);
  assert.doesNotMatch(html, /<script>alert/);
});
