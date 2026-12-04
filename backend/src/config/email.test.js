import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import test, { mock } from "node:test";
import {
  DEFAULT_BREVO_API_URL,
  DEFAULT_EMAIL_API_TIMEOUT_MS,
  getEmailDeliveryLogContext,
  sendBrevoEmail,
  sendGroupInvitationEmail,
  sendGroupRefundReceiptEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email.js";

const BREVO_ENV_KEYS = [
  "BREVO_API_KEY",
  "BREVO_API_URL",
  "EMAIL_FROM",
  "EMAIL_API_TIMEOUT_MS",
  "EMAIL_LOGO_URL",
  "FRONTEND_URL",
];

const configureBrevoEnv = (t, overrides = {}) => {
  const originals = Object.fromEntries(BREVO_ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of BREVO_ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    BREVO_API_KEY: "brevo-test-key-never-log",
    EMAIL_FROM: 'SNPL PORT <verified@example.test>',
    ...overrides,
  });
  t.after(() => {
    for (const key of BREVO_ENV_KEYS) {
      if (originals[key] === undefined) delete process.env[key];
      else process.env[key] = originals[key];
    }
  });
};

const mockBrevoResponse = (t, { statusCode = 201, body = "", timeout = false } = {}) => {
  let requestDetails;
  const requestMock = mock.method(https, "request", (url, options, onResponse) => {
    requestDetails = { url: new URL(url), options, payload: null };
    const request = new EventEmitter();
    request.end = (payload) => {
      requestDetails.payload = JSON.parse(payload);
      queueMicrotask(() => {
        if (timeout) {
          request.emit("timeout");
          return;
        }
        const response = new EventEmitter();
        response.statusCode = statusCode;
        response.resume = () => {};
        onResponse(response);
        if (body) response.emit("data", body);
        response.emit("end");
      });
    };
    request.destroy = (error) => queueMicrotask(() => request.emit("error", error));
    return request;
  });
  t.after(() => mock.restoreAll());
  return { getRequestDetails: () => requestDetails, requestMock };
};

test("verification email uses Brevo API auth, sender schema, and escaped HTML plus text content", async (t) => {
  configureBrevoEnv(t);
  const { getRequestDetails } = mockBrevoResponse(t);
  await sendVerificationEmail({
    to: "member@example.test",
    username: '<img src=x onerror="run()">',
    verificationUrl: 'https://example.test/verify?a="&b=1',
  });

  const request = getRequestDetails();
  assert.equal(request.url.toString(), DEFAULT_BREVO_API_URL);
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers["api-key"], "brevo-test-key-never-log");
  assert.equal(request.options.headers.Authorization, undefined);
  assert.equal(request.options.timeout, DEFAULT_EMAIL_API_TIMEOUT_MS);
  assert.deepEqual(request.payload.sender, { name: "SNPL PORT", email: "verified@example.test" });
  assert.deepEqual(request.payload.to, [{ email: "member@example.test" }]);
  assert.equal(request.payload.subject, "Verify your SNPL PORT account");
  assert.match(request.payload.htmlContent, /&lt;img src=x onerror=&quot;run\(\)&quot;&gt;/);
  assert.doesNotMatch(request.payload.htmlContent, /<img src=x onerror=/);
  assert.match(request.payload.htmlContent, /href="https:\/\/example\.test\/verify\?a=&quot;&amp;b=1"/);
  assert.match(request.payload.textContent, /https:\/\/example\.test\/verify\?a="&b=1/);
});

test("password reset email supports a configured HTTPS endpoint, timeout, and optional HTTPS logo", async (t) => {
  configureBrevoEnv(t, {
    BREVO_API_URL: "https://brevo.example.test/v3/test-email",
    EMAIL_API_TIMEOUT_MS: "15000",
    EMAIL_LOGO_URL: "https://assets.example.test/snpl-logo.png",
    EMAIL_FROM: "verified@example.test",
  });
  const { getRequestDetails } = mockBrevoResponse(t);
  await sendPasswordResetEmail({
    to: "member@example.test",
    username: "<script>alert('x')</script>",
    resetUrl: "https://example.test/reset?token=a&next=b",
  });

  const request = getRequestDetails();
  assert.equal(request.url.toString(), "https://brevo.example.test/v3/test-email");
  assert.equal(request.options.timeout, 15000);
  assert.deepEqual(request.payload.sender, { name: "SNPL PORT", email: "verified@example.test" });
  assert.equal(request.payload.subject, "Reset your SNPL PORT password");
  assert.match(request.payload.htmlContent, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  assert.match(request.payload.htmlContent, /https:\/\/assets\.example\.test\/snpl-logo\.png/);
  assert.match(request.payload.textContent, /expires in 15 minutes/);
});

test("transactional emails use the deployed SNPL logo and mint, white, and grey email palette by default", async (t) => {
  configureBrevoEnv(t, { FRONTEND_URL: "https://snplport.vercel.app" });
  const { getRequestDetails } = mockBrevoResponse(t);
  await sendVerificationEmail({
    to: "member@example.test",
    username: "member",
    verificationUrl: "https://snplport.vercel.app/verify/test-token",
  });

  const html = getRequestDetails().payload.htmlContent;
  assert.match(html, /src="https:\/\/snplport\.vercel\.app\/snpl-port-logo\.png"/);
  assert.match(html, /background:#f0faf8/);
  assert.match(html, /color:#1596a0/);
  assert.match(html, /border:1px solid #dce9e6/);
  assert.doesNotMatch(html, /#2d1e2f|#ef476f|#f7f2f7/i);
});

test("Brevo 2xx responses succeed even when the provider returns no response body", async (t) => {
  configureBrevoEnv(t);
  mockBrevoResponse(t, { statusCode: 204 });
  const result = await sendBrevoEmail({
    to: "member@example.test",
    subject: "Delivery test",
    html: "<p>Hello</p>",
    text: "Hello",
  });
  assert.deepEqual(result, { accepted: true, statusCode: 204 });
});

test("Brevo API rejections expose status metadata without provider body or credentials", async (t) => {
  configureBrevoEnv(t);
  mockBrevoResponse(t, {
    statusCode: 401,
    body: JSON.stringify({ message: "Rejected for member@example.test, key=private-value" }),
  });
  await assert.rejects(
    sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "<p>Hi</p>", text: "Hi" }),
    (error) => {
      const logContext = getEmailDeliveryLogContext(error);
      assert.deepEqual(logContext, {
        provider: "brevo",
        errorType: "EmailDeliveryError",
        errorCode: "BREVO_API_REJECTED",
        statusCode: 401,
      });
      assert.doesNotMatch(JSON.stringify(logContext), /member@example|private-value|brevo-test-key/);
      return true;
    },
  );
});

test("missing credentials, sender, insecure endpoint, and out-of-range timeout fail before network access", async (t) => {
  configureBrevoEnv(t);
  const { requestMock } = mockBrevoResponse(t);
  const validEnv = {
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
  };

  delete process.env.BREVO_API_KEY;
  await assert.rejects(sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "x", text: "x" }), { code: "BREVO_API_KEY_MISSING" });
  process.env.BREVO_API_KEY = validEnv.BREVO_API_KEY;

  delete process.env.EMAIL_FROM;
  await assert.rejects(sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "x", text: "x" }), { code: "EMAIL_FROM_MISSING" });
  process.env.EMAIL_FROM = validEnv.EMAIL_FROM;

  process.env.BREVO_API_URL = "http://brevo.example.test/send";
  await assert.rejects(sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "x", text: "x" }), { code: "BREVO_API_URL_INVALID" });

  process.env.BREVO_API_URL = DEFAULT_BREVO_API_URL;
  process.env.EMAIL_API_TIMEOUT_MS = "120001";
  await assert.rejects(sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "x", text: "x" }), { code: "EMAIL_API_TIMEOUT_INVALID" });
  assert.equal(requestMock.mock.callCount(), 0);
});

test("timeout failures are categorized without exposing their message", async (t) => {
  configureBrevoEnv(t);
  mockBrevoResponse(t, { timeout: true });
  await assert.rejects(
    sendBrevoEmail({ to: "member@example.test", subject: "Test", html: "x", text: "x" }),
    (error) => {
      assert.equal(getEmailDeliveryLogContext(error).errorCode, "BREVO_API_TIMEOUT");
      assert.doesNotMatch(JSON.stringify(getEmailDeliveryLogContext(error)), /member@example|private-value/);
      return true;
    },
  );
});

test("group invitation email provides accept and reject links with escaped branded content", async (t) => {
  configureBrevoEnv(t);
  const { getRequestDetails } = mockBrevoResponse(t);
  await sendGroupInvitationEmail({
    to: "invitee@example.test",
    username: "<member>",
    inviterName: "friend & co",
    groupName: "Weekend <walkers>",
    acceptUrl: "https://snplport.netlify.app/groups/invitations/1#token=secret&decision=ACCEPTED",
    rejectUrl: "https://snplport.netlify.app/groups/invitations/1#token=secret&decision=REJECTED",
  });

  const payload = getRequestDetails().payload;
  assert.equal(payload.to[0].email, "invitee@example.test");
  assert.match(payload.subject, /Weekend <walkers>/);
  assert.match(payload.textContent, /Accept invitation:/);
  assert.match(payload.textContent, /Reject invitation:/);
  assert.match(payload.textContent, /adds you to the group immediately/i);
  assert.match(payload.htmlContent, /Accept invitation/);
  assert.match(payload.htmlContent, /Reject invitation/);
  assert.match(payload.htmlContent, /&lt;member&gt;/);
  assert.match(payload.htmlContent, /Weekend &lt;walkers&gt;/);
  assert.doesNotMatch(payload.htmlContent, /<member>|<walkers>/);
});

test("group reimbursement receipt email states the Paystack TEST refund amount and reference", async (t) => {
  configureBrevoEnv(t);
  const { getRequestDetails } = mockBrevoResponse(t);
  await sendGroupRefundReceiptEmail({ to: "member@example.test", username: "member", groupName: "AI Tools", amount: 125.5, currency: "ZAR", refundReference: "snpl-rf-test-001" });
  const payload = getRequestDetails().payload;
  assert.equal(payload.to[0].email, "member@example.test");
  assert.match(payload.subject, /R\s?125[,.]50/);
  assert.match(payload.textContent, /Paystack TEST refund of R\s?125[,.]50 was processed/);
  assert.match(payload.textContent, /snpl-rf-test-001/);
});
