import { DEFAULT_FRONTEND_ORIGIN } from "./constants.js";
import https from "node:https";
import { escapeHtml } from "../utils/emailHtml.js";

export const DEFAULT_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
export const DEFAULT_EMAIL_API_TIMEOUT_MS = 60_000;
const MIN_EMAIL_API_TIMEOUT_MS = 1_000;
const MAX_EMAIL_API_TIMEOUT_MS = 120_000;

export class EmailDeliveryError extends Error {
  constructor(message, { code = "BREVO_DELIVERY_FAILED", statusCode } = {}) {
    super(message);
    this.name = "EmailDeliveryError";
    this.code = code;
    if (Number.isInteger(statusCode)) this.statusCode = statusCode;
  }
}

const getEmailConfig = () => {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) {
    throw new EmailDeliveryError("Brevo API key is not configured.", {
      code: "BREVO_API_KEY_MISSING",
    });
  }

  const senderValue = process.env.EMAIL_FROM?.trim();
  if (!senderValue) {
    throw new EmailDeliveryError("EMAIL_FROM is not configured.", {
      code: "EMAIL_FROM_MISSING",
    });
  }

  const senderMatch = senderValue.match(/^(?:"?([^<>\r\n]+?)"?\s*)?<([^<>\s]+)>$/);
  const senderEmail = (senderMatch?.[2] || senderValue).trim();
  const senderName = (senderMatch?.[1] || "SNPL PORT").trim();
  if (
    /[\r\n]/.test(senderValue) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail) ||
    !senderName
  ) {
    throw new EmailDeliveryError("EMAIL_FROM must be a valid sender email address.", {
      code: "EMAIL_FROM_INVALID",
    });
  }

  let apiUrl;
  try {
    apiUrl = new URL(process.env.BREVO_API_URL?.trim() || DEFAULT_BREVO_API_URL);
  } catch {
    throw new EmailDeliveryError("BREVO_API_URL must be a valid HTTPS URL.", {
      code: "BREVO_API_URL_INVALID",
    });
  }
  if (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password || apiUrl.hash) {
    throw new EmailDeliveryError("BREVO_API_URL must be a valid HTTPS URL.", {
      code: "BREVO_API_URL_INVALID",
    });
  }

  const configuredTimeout = process.env.EMAIL_API_TIMEOUT_MS;
  const timeoutMs = configuredTimeout === undefined || configuredTimeout.trim() === ""
    ? DEFAULT_EMAIL_API_TIMEOUT_MS
    : Number(configuredTimeout);
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < MIN_EMAIL_API_TIMEOUT_MS ||
    timeoutMs > MAX_EMAIL_API_TIMEOUT_MS
  ) {
    throw new EmailDeliveryError(
      `EMAIL_API_TIMEOUT_MS must be an integer from ${MIN_EMAIL_API_TIMEOUT_MS} to ${MAX_EMAIL_API_TIMEOUT_MS}.`,
      { code: "EMAIL_API_TIMEOUT_INVALID" },
    );
  }

  return {
    apiKey,
    apiUrl,
    timeoutMs,
    sender: { name: senderName, email: senderEmail },
  };
};

export const sendBrevoEmail = async ({ to, subject, html, text }) => {
  const config = getEmailConfig();
  if (typeof to !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
    throw new EmailDeliveryError("A valid email recipient is required.", {
      code: "EMAIL_RECIPIENT_INVALID",
    });
  }
  if (typeof subject !== "string" || !subject.trim() || typeof html !== "string" || typeof text !== "string") {
    throw new EmailDeliveryError("Email subject and content are required.", {
      code: "EMAIL_CONTENT_INVALID",
    });
  }

  const payload = JSON.stringify({
    sender: config.sender,
    to: [{ email: to.trim() }],
    subject: subject.trim(),
    htmlContent: html,
    textContent: text,
  });

  return new Promise((resolve, reject) => {
    const request = https.request(config.apiUrl, {
      method: "POST",
      timeout: config.timeoutMs,
      headers: {
        "api-key": config.apiKey,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
    }, (response) => {
      response.resume();
      response.on("end", () => {
        if (response.statusCode && response.statusCode >= 200 && response.statusCode < 300) {
          resolve({ accepted: true, statusCode: response.statusCode });
          return;
        }
        reject(new EmailDeliveryError("Brevo rejected the email request.", {
          code: "BREVO_API_REJECTED",
          statusCode: response.statusCode,
        }));
      });
    });

    request.on("timeout", () => {
      request.destroy(new EmailDeliveryError("Brevo email request timed out.", {
        code: "BREVO_API_TIMEOUT",
      }));
    });
    request.on("error", reject);
    request.end(payload);
  });
};

export const getEmailDeliveryLogContext = (error) => {
  const context = {
    provider: "brevo",
    errorType: error instanceof Error ? error.name : "UnknownError",
  };
  if (typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)) {
    context.errorCode = error.code;
  }
  if (Number.isInteger(error?.statusCode)) context.statusCode = error.statusCode;
  return context;
};

const getEmailLogo = () => {
  const configuredLogo = process.env.EMAIL_LOGO_URL?.trim();
  try {
    const frontendUrl = process.env.FRONTEND_URL?.trim() || DEFAULT_FRONTEND_ORIGIN;
    const logoUrl = configuredLogo
      ? new URL(configuredLogo)
      : new URL("/snpl-port-logo.png", frontendUrl);
    return logoUrl.protocol === "https:" && !logoUrl.username && !logoUrl.password
      ? logoUrl.toString()
      : null;
  } catch {
    return null;
  }
};

const renderEmailHtml = ({ heading, paragraphs, actionLabel, actionUrl, secondaryActionLabel, secondaryActionUrl }) => {
  const logoUrl = getEmailLogo();
  const logo = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="SNPL PORT" width="80" height="80" style="display:block;width:80px;height:80px;object-fit:contain;margin:0 auto 12px;border-radius:16px;background:#ffffff;" />`
    : "";
  const paragraphMarkup = paragraphs
    .map((paragraph) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#465757;">${paragraph}</p>`)
    .join("");
  const action = actionUrl
    ? `<p style="margin:26px 0;"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#1596a0;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:12px;font-weight:700;">${escapeHtml(actionLabel)}</a></p><p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#647474;">If the button does not work, open this link:<br /><a href="${escapeHtml(actionUrl)}" style="color:#0e737d;word-break:break-all;">${escapeHtml(actionUrl)}</a></p>`
    : "";
  const secondaryAction = secondaryActionUrl
    ? `<p style="margin:12px 0 20px;"><a href="${escapeHtml(secondaryActionUrl)}" style="display:inline-block;background:#e9eeee;color:#172323;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:700;">${escapeHtml(secondaryActionLabel || "Decline invitation")}</a></p>`
    : "";

  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${escapeHtml(heading)}</title></head><body style="margin:0;padding:24px;background:#f0faf8;font-family:Arial,Helvetica,sans-serif;color:#172323;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dce9e6;border-radius:18px;overflow:hidden;"><tr><td style="padding:28px 30px;background:#ffffff;text-align:center;border-bottom:1px solid #dce9e6;">${logo}<div style="font-size:12px;letter-spacing:.18em;font-weight:700;color:#172323;">SNPL <span style="color:#1596a0;">PORT</span></div></td></tr><tr><td style="padding:32px;"><h1 style="margin:0 0 20px;font-size:24px;line-height:1.25;color:#172323;">${escapeHtml(heading)}</h1>${paragraphMarkup}${action}${secondaryAction}<p style="margin:28px 0 0;padding-top:18px;border-top:1px solid #dce9e6;font-size:12px;line-height:1.6;color:#647474;">If you did not request this message, you can ignore it. SNPL PORT community support.</p></td></tr></table></td></tr></table></body></html>`;
};

const sendAccountEmail = ({ to, subject, heading, text, paragraphs, actionLabel, actionUrl }) =>
  sendBrevoEmail({
    to,
    subject,
    text,
    html: renderEmailHtml({ heading, paragraphs, actionLabel, actionUrl }),
  });

const sendVerificationEmail = ({ to, username, verificationUrl }) => {
  const safeUsername = typeof username === "string" ? username.trim() : "there";
  return sendAccountEmail({
    to,
    subject: "Verify your SNPL PORT account",
    heading: "Welcome to SNPL PORT",
    text: `Hi ${safeUsername},\n\nPlease verify your email address to finish setting up your SNPL PORT account.\n\nVerify your email: ${verificationUrl}\n\nIf you did not create this account, you can ignore this message.`,
    paragraphs: [
      `Hi ${escapeHtml(safeUsername)},`,
      "Please verify your email address to finish setting up your SNPL PORT account.",
    ],
    actionLabel: "Verify email address",
    actionUrl: verificationUrl,
  });
};

const sendPasswordResetEmail = ({ to, username, resetUrl }) => {
  const safeUsername = typeof username === "string" ? username.trim() : "there";
  return sendAccountEmail({
    to,
    subject: "Reset your SNPL PORT password",
    heading: "Password reset requested",
    text: `Hi ${safeUsername},\n\nUse the link below to choose a new SNPL PORT password. This link expires in 15 minutes.\n\nReset your password: ${resetUrl}\n\nIf you did not request a password reset, you can ignore this message.`,
    paragraphs: [
      `Hi ${escapeHtml(safeUsername)},`,
      "Use the button below to choose a new SNPL PORT password. This link expires in 15 minutes.",
    ],
    actionLabel: "Reset password",
    actionUrl: resetUrl,
  });
};

const sendGroupInvitationEmail = ({ to, username, inviterName, groupName, acceptUrl, rejectUrl }) => {
  const safeUsername = typeof username === "string" && username.trim() ? username.trim() : "there";
  const safeInviter = typeof inviterName === "string" && inviterName.trim() ? inviterName.trim() : "An SNPL member";
  const safeGroup = typeof groupName === "string" && groupName.trim() ? groupName.trim() : "an SNPL group";
  return sendBrevoEmail({
    to,
    subject: `You are invited to join ${safeGroup}`,
    text: `Hi ${safeUsername},\n\n${safeInviter} invited you to join ${safeGroup} on SNPL PORT.\n\nAccept invitation: ${acceptUrl}\nReject invitation: ${rejectUrl}\n\nAccepting adds you to the group immediately. You can ignore this email if you do not want to join.`,
    html: renderEmailHtml({
      heading: "You have a group invitation",
      paragraphs: [
        `Hi ${escapeHtml(safeUsername)},`,
        `<strong>${escapeHtml(safeInviter)}</strong> invited you to join <strong>${escapeHtml(safeGroup)}</strong> on SNPL PORT. Accepting adds you to the group immediately.`,
        "You can ignore this email if you do not want to join.",
      ],
      actionLabel: "Accept invitation",
      actionUrl: acceptUrl,
      secondaryActionLabel: "Reject invitation",
      secondaryActionUrl: rejectUrl,
    }),
  });
};

const sendGroupRefundReceiptEmail = ({ to, username, groupName, amount, currency = "ZAR", refundReference, simulated = false }) => {
  const safeUsername = typeof username === "string" && username.trim() ? username.trim() : "there";
  const safeGroup = typeof groupName === "string" && groupName.trim() ? groupName.trim() : "your SNPL group";
  const safeAmount = new Intl.NumberFormat("en-ZA", { style: "currency", currency }).format(amount);
  const receiptLine = simulated
    ? `This is a simulated reimbursement for ${safeAmount}. No Paystack refund was issued because this contribution was not a Paystack transaction.`
    : `A Paystack TEST refund of ${safeAmount} was processed for this group's closure.`;
  return sendBrevoEmail({
    to,
    subject: `SNPL PORT reimbursement receipt: ${safeAmount}`,
    text: `Hi ${safeUsername},\n\nThis is your reimbursement receipt for ${safeGroup}.\n\n${receiptLine}\nRefund reference: ${refundReference}\n\nThis receipt relates to a Paystack TEST transaction.`,
    html: renderEmailHtml({
      heading: "Group reimbursement receipt",
      paragraphs: [
        `Hi ${escapeHtml(safeUsername)},`,
        `This is your reimbursement receipt for <strong>${escapeHtml(safeGroup)}</strong>.`,
        escapeHtml(receiptLine),
        `Refund reference: <strong>${escapeHtml(refundReference)}</strong>`,
        "This receipt relates to a Paystack TEST transaction.",
      ],
    }),
  });
};

export { sendGroupInvitationEmail, sendGroupRefundReceiptEmail, sendPasswordResetEmail, sendVerificationEmail };
export default sendVerificationEmail;
