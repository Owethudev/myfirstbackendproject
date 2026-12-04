import assert from "node:assert/strict";
import test from "node:test";
import { createPaystackTestGateway, isPaystackTestConfigured } from "./paystack.js";

const validEnv = {
  PAYSTACK_ENVIRONMENT: "test",
  PAYSTACK_PUBLIC_KEY: "pk_test_example123",
  PAYSTACK_SECRET_KEY: "sk_test_example123",
};

test("Paystack gateway accepts only an explicit environment and matching test keys", () => {
  assert.equal(isPaystackTestConfigured(validEnv), true);
  assert.equal(isPaystackTestConfigured({ ...validEnv, PAYSTACK_ENVIRONMENT: "live" }), false);
  assert.equal(isPaystackTestConfigured({ ...validEnv, PAYSTACK_SECRET_KEY: "sk_live_example123" }), false);
  assert.equal(isPaystackTestConfigured({ ...validEnv, PAYSTACK_PUBLIC_KEY: "pk_live_example123" }), false);
});

test("Paystack initialize uses fixed HTTPS test API, bounded timeout, and returns validated checkout URL", async () => {
  let request;
  const gateway = createPaystackTestGateway({
    env: validEnv,
    fetchImpl: async (url, options) => {
      request = { url, options };
          return { ok: true, json: async () => ({ status: true, data: { authorization_url: "https://checkout.paystack.com/test-code", access_code: "test-code", reference: "snpl-test-ref" } }) };
    },
  });
  const result = await gateway.initializeTransaction({ email: "member@example.test", amountCents: 1234, currency: "ZAR", reference: "snpl-test-ref", callbackUrl: "https://snpl.example.test/groups/g1", metadata: { groupId: "g1" } });
  assert.equal(request.url, "https://api.paystack.co/transaction/initialize");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer sk_test_example123");
  assert.equal(request.options.signal.aborted, false);
  assert.deepEqual(JSON.parse(request.options.body), { email: "member@example.test", amount: 1234, currency: "ZAR", reference: "snpl-test-ref", callback_url: "https://snpl.example.test/groups/g1", metadata: { groupId: "g1" } });
  assert.equal(result.authorizationUrl, "https://checkout.paystack.com/test-code");
});

test("Paystack gateway rejects live or missing config before network access and sanitizes provider errors", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: false, json: async () => ({ status: false, message: "secret provider data" }) }; };
  const badConfig = createPaystackTestGateway({ env: { ...validEnv, PAYSTACK_SECRET_KEY: "sk_live_wrong" }, fetchImpl });
  await assert.rejects(badConfig.verifyTransaction("reference"), { code: "PAYSTACK_TEST_CONFIG_REQUIRED" });
  const gateway = createPaystackTestGateway({ env: validEnv, fetchImpl });
  await assert.rejects(gateway.verifyTransaction("reference"), (error) => error.code === "PAYSTACK_REJECTED" && !error.message.includes("secret provider data"));
  assert.equal(calls, 1);
});

test("Paystack gateway rejects callback checkout URLs outside the trusted HTTPS host", async () => {
  const gateway = createPaystackTestGateway({ env: validEnv, fetchImpl: async () => ({ ok: true, json: async () => ({ status: true, data: { authorization_url: "https://evil.example.test/steal", access_code: "code", reference: "safe-test-reference" } }) }) });
  await assert.rejects(gateway.initializeTransaction({ email: "a@example.test", amountCents: 10, currency: "ZAR", reference: "safe-test-reference", callbackUrl: "https://snpl.example.test", metadata: {} }), { code: "PAYSTACK_INVALID_CHECKOUT_URL" });
});

test("Paystack gateway bounds requests and rejects invalid transaction references before network access", async () => {
  let calls = 0;
  const gateway = createPaystackTestGateway({ env: validEnv, fetchImpl: async () => { calls += 1; throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); } });
  await assert.rejects(gateway.initializeTransaction({ email: "member@example.test", amountCents: 2500, currency: "ZAR", reference: "not_allowed_underscores", callbackUrl: "https://snpl.example.test", metadata: {} }), { code: "PAYSTACK_INVALID_REFERENCE" });
  assert.equal(calls, 0);
  await assert.rejects(gateway.verifyTransaction("snpl-test-reference"), { code: "PAYSTACK_TIMEOUT" });
  assert.equal(calls, 1);
});

test("Paystack refund API uses only test credentials, exact cents, and an idempotent refund reference", async () => {
  const requests = [];
  const gateway = createPaystackTestGateway({
    env: validEnv,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (options.method === "POST") return { ok: true, json: async () => ({ status: true, data: { id: 52, status: "pending", reference: "snpl-rf-contrib-1" } }) };
      return { ok: true, json: async () => ({ status: true, data: [{ id: 52, status: "processed", reference: "snpl-rf-contrib-1" }] }) };
    },
  });
  const created = await gateway.createRefund({ transactionReference: "snpl-payment-reference-1", amountCents: 1250, currency: "ZAR", reference: "snpl-rf-contrib-1" });
  assert.equal(created.status, "pending");
  assert.equal(requests[0].url, "https://api.paystack.co/refund");
  assert.equal(requests[0].options.headers.Authorization, "Bearer sk_test_example123");
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    transaction: "snpl-payment-reference-1", amount: 1250, currency: "ZAR", reference: "snpl-rf-contrib-1",
    customer_note: "SNPL group deletion reimbursement", merchant_note: "SNPL group deletion reimbursement",
  });
  const fetched = await gateway.getRefundByReference("snpl-rf-contrib-1");
  assert.equal(requests[1].url, "https://api.paystack.co/refund?reference=snpl-rf-contrib-1");
  assert.equal(fetched.status, "processed");
});
