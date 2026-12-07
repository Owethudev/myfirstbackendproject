import { DEFAULT_FRONTEND_ORIGIN } from "../config/constants.js";
import crypto from "crypto";
import { getEmailDeliveryLogContext, sendPasswordResetEmail } from "../config/email.js";
import { createError, createResult } from "../utils/controllerResponse.js";
import { hashPassword } from "../utils/passwordHash.js";
import { findUserByEmail, findUserByResetToken, replacePasswordUsingResetToken, saveUser } from "../repositories/user.repository.js";
import { revokeAllUserSessions } from "./session.service.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");

const isValidPassword = (password) => typeof password === "string" && password.trim().length >= 6;

const forgotPassword = async (email, sendResetEmail = sendPasswordResetEmail) => {
  const normalizedEmail = normalizeEmail(email);

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    return createError(400, "Please provide a valid email address.");
  }

  const user = await findUserByEmail(normalizedEmail);

  if (user) {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");

    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    await saveUser(user);

    try {
      const frontendUrl = new URL(process.env.FRONTEND_URL?.trim() || DEFAULT_FRONTEND_ORIGIN);
      const allowedProtocol = frontendUrl.protocol === "https:" ||
        (process.env.NODE_ENV !== "production" && frontendUrl.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(frontendUrl.hostname));
      if (!allowedProtocol || frontendUrl.username || frontendUrl.password) {
        throw new Error("FRONTEND_URL must be a valid HTTPS URL.");
      }
      const resetUrl = new URL(`/reset-password/${rawToken}`, frontendUrl).toString();
      await sendResetEmail({
        to: user.email,
        username: user.username,
        resetUrl,
      });
    } catch (error) {
      console.error("Password reset email delivery failed", getEmailDeliveryLogContext(error));
    }
  }

  return createResult(200, {
    message:
      "If an account exists with that email, we'll try to send a password reset link. If it doesn't arrive, submit another request; only the newest link will work.",
  });
};

const invalidResetToken = () => createError(400, "Invalid or expired reset token.");

const resetPassword = async ({ token, password } = {}) => {
  if (!token || !isValidPassword(password)) {
    return createError(400, "A valid reset token and password are required.");
  }

  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return invalidResetToken();
  }

  const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
  const user = await findUserByResetToken(hashedToken);
  if (!user) return invalidResetToken();

  const passwordHash = await hashPassword(password);
  // Keep the existing fail-closed order if the session store is unavailable.
  await revokeAllUserSessions(user._id);
  // The password and token change together only if this link is still current.
  const changed = await replacePasswordUsingResetToken(user._id, hashedToken, passwordHash);
  if (!changed) return invalidResetToken();

  return createResult(200, {
    success: true,
    message: "Password reset successfully. You can now log in.",
  });
};

export { forgotPassword, resetPassword };
export default { forgotPassword, resetPassword };
