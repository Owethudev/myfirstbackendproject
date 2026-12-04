const PAYSTACK_API_BASE = "https://api.paystack.co";
const PAYSTACK_TIMEOUT_MS = 15000;

export class PaystackError extends Error {
  constructor(code, message = "Paystack test service is unavailable.") {
    super(message);
    this.name = "PaystackError";
    this.code = code;
  }
}

export const isPaystackTestConfigured = (env = process.env) =>
  env.PAYSTACK_ENVIRONMENT?.trim().toLowerCase() === "test" &&
  /^pk_test_[A-Za-z0-9]+$/.test(env.PAYSTACK_PUBLIC_KEY?.trim() ?? "") &&
  /^sk_test_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY?.trim() ?? "");

const getTestSecret = (env) => {
  if (!isPaystackTestConfigured(env)) {
    throw new PaystackError("PAYSTACK_TEST_CONFIG_REQUIRED", "Paystack test mode is not configured. Set PAYSTACK_ENVIRONMENT=test and provide test keys.");
  }
  return env.PAYSTACK_SECRET_KEY.trim();
};

const requestPaystack = async (path, { method = "GET", body, env, fetchImpl }) => {
  const secret = getTestSecret(env);
  let response;
  try {
    response = await fetchImpl(`${PAYSTACK_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secret}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(PAYSTACK_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") throw new PaystackError("PAYSTACK_TIMEOUT");
    throw new PaystackError("PAYSTACK_NETWORK_ERROR");
  }

  let payload;
  try { payload = await response.json(); } catch { throw new PaystackError("PAYSTACK_INVALID_RESPONSE"); }
  if (!response.ok || payload?.status !== true || !payload.data) {
    throw new PaystackError("PAYSTACK_REJECTED");
  }
  return payload.data;
};

export const createPaystackTestGateway = ({ env = process.env, fetchImpl = globalThis.fetch } = {}) => ({
  isConfigured: () => isPaystackTestConfigured(env),
  initializeTransaction: async ({ email, amountCents, currency, reference, callbackUrl, metadata }) => {
    if (typeof fetchImpl !== "function") throw new PaystackError("PAYSTACK_FETCH_UNAVAILABLE");
    if (typeof reference !== "string" || !/^[A-Za-z0-9.=\-]{12,100}$/.test(reference)) throw new PaystackError("PAYSTACK_INVALID_REFERENCE");
    const data = await requestPaystack("/transaction/initialize", {
      method: "POST",
      env,
      fetchImpl,
      body: { email, amount: amountCents, currency, reference, callback_url: callbackUrl, metadata },
    });
    let authorizationUrl;
    try { authorizationUrl = new URL(data.authorization_url); } catch { throw new PaystackError("PAYSTACK_INVALID_CHECKOUT_URL"); }
    if (authorizationUrl.protocol !== "https:" || authorizationUrl.hostname !== "checkout.paystack.com") {
      throw new PaystackError("PAYSTACK_INVALID_CHECKOUT_URL");
    }
    if (data.reference !== reference || typeof data.access_code !== "string") throw new PaystackError("PAYSTACK_INVALID_RESPONSE");
    return { authorizationUrl: authorizationUrl.toString(), accessCode: data.access_code, reference: data.reference };
  },
  verifyTransaction: async (reference) => {
    if (typeof fetchImpl !== "function") throw new PaystackError("PAYSTACK_FETCH_UNAVAILABLE");
    const data = await requestPaystack(`/transaction/verify/${encodeURIComponent(reference)}`, { env, fetchImpl });
    return data;
  },
  createRefund: async ({ transactionReference, amountCents, currency = "ZAR", reference }) => {
    if (typeof fetchImpl !== "function") throw new PaystackError("PAYSTACK_FETCH_UNAVAILABLE");
    if (typeof transactionReference !== "string" || !/^[A-Za-z0-9.=_-]{12,100}$/.test(transactionReference)) throw new PaystackError("PAYSTACK_INVALID_REFERENCE");
    if (!Number.isSafeInteger(amountCents) || amountCents < 1 || currency !== "ZAR") throw new PaystackError("PAYSTACK_INVALID_REFUND");
    if (typeof reference !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(reference)) throw new PaystackError("PAYSTACK_INVALID_REFUND_REFERENCE");
    return requestPaystack("/refund", {
      method: "POST",
      env,
      fetchImpl,
      body: { transaction: transactionReference, amount: amountCents, currency, reference, customer_note: "SNPL group deletion reimbursement", merchant_note: "SNPL group deletion reimbursement" },
    });
  },
  getRefundByReference: async (reference) => {
    if (typeof fetchImpl !== "function") throw new PaystackError("PAYSTACK_FETCH_UNAVAILABLE");
    if (typeof reference !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(reference)) throw new PaystackError("PAYSTACK_INVALID_REFUND_REFERENCE");
    const data = await requestPaystack(`/refund?reference=${encodeURIComponent(reference)}`, { env, fetchImpl });
    return Array.isArray(data) ? data.find((refund) => refund.reference === reference) ?? null : null;
  },
});

export const paystackTestGateway = createPaystackTestGateway();
