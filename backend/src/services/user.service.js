import bcrypt from "bcrypt";
import { v4 as uuidv4 } from "uuid";
import { getEmailDeliveryLogContext, sendVerificationEmail } from "../config/email.js";
import { createError, createResult } from "../utils/controllerResponse.js";
import { signAccessToken } from "../utils/auth.js";
import { createSession, revokeAllUserSessions, revokeSession } from "../services/session.service.js";
import {
  countPosts,
  countUsers,
  consumeUserVerificationToken,
  createUser,
  deleteUserByEmail,
  findUserByEmail,
  findUserById,
  findUsers,
  saveUser,
} from "../repositories/user.repository.js";

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH = "$2b$10$AEaWEXNFNYHusKXsgqzbR.gbSK9EfRlksxP7bq2yUhyxxLubjX2WK";
const LOGIN_FAILURE = "Invalid email or password.";
const REGISTRATION_ACCEPTED_MESSAGE =
  "Verification email sent. Please check your inbox.";

const registrationAccepted = () =>
  createResult(202, {
    success: true,
    message: REGISTRATION_ACCEPTED_MESSAGE,
  });

const buildVerificationTokenExpiry = (now = new Date()) =>
  new Date(now.getTime() + VERIFICATION_TOKEN_TTL_MS);

const normalizeEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");

const validateRequiredFields = (fields, payload) => {
  const missing = Object.entries(fields).filter(([, value]) => !value);
  if (missing.length) {
    return createError(400, `Please provide ${missing.map(([key]) => key).join(", ")}`);
  }

  return null;
};

const registerUser = async (
  { username, email, password },
  sendVerification = sendVerificationEmail,
  logger = console,
) => {
  const inputValidation = validateRequiredFields({ username, email, password }, { username, email, password });
  if (inputValidation) return inputValidation;

  const normalizedEmail = normalizeEmail(email);
  const existing = await findUserByEmail(normalizedEmail);
  if (existing) {
    return registrationAccepted();
  }

  const verificationToken = uuidv4();
  const user = await createUser({
    username,
    email: normalizedEmail,
    password,
    verified: false,
    verificationToken,
    verificationTokenExpires: buildVerificationTokenExpiry(),
  });

  const baseUrl = process.env.BACKEND_URL || process.env.VITE_API_BASE_URL || "https://snpl-port.onrender.com";
  const verificationUrl = `${baseUrl}/api/v1/users/verify/${verificationToken}`;

  try {
    await sendVerification({
      to: user.email,
      username: user.username,
      verificationUrl,
    });
  } catch (emailError) {
    await deleteUserByEmail(user.email);
    logger.error("Verification email delivery failed", getEmailDeliveryLogContext(emailError));
    return createError(500, "Account could not be created because the verification email could not be sent.");
  }

  return registrationAccepted();
};

const verifyUser = async (token) => {
  if (!token) {
    return createError(400, "Verification token is required");
  }

  const user = await consumeUserVerificationToken(token);
  if (!user) {
    return createError(400, "Invalid or expired verification token");
  }

  return createResult(200, {
    redirectUrl: `${process.env.FRONTEND_URL || process.env.VITE_API_BASE_URL || process.env.BACKEND_URL || "https://snpl-port.onrender.com"}/?verified=1`,
  });
};

const loginUser = async ({ email, password }) => {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !password) {
    return createError(400, "Please provide email and password");
  }

  const user = await findUserByEmail(normalizedEmail);
  if (!user) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    return createError(401, LOGIN_FAILURE);
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    return createError(401, LOGIN_FAILURE);
  }

  if (!user.verified) {
    return createError(403, "Please verify your email before logging in");
  }

  if (user.suspended) {
    return createError(403, "Account suspended.");
  }

  const session = await createSession({ userId: user._id });
  const token = signAccessToken(user, session.sessionId);

  return createResult(200, {
    message: "Welcome back.",
    token,
    sessionId: session.sessionId,
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
    },
  });
};

const logoutUser = async (userId, sessionId, logoutAll = false) => {
  if (!userId || !sessionId) {
    return createError(401, "Session expired.");
  }

  if (logoutAll) {
    await revokeAllUserSessions(userId);
  } else {
    await revokeSession(sessionId, userId);
  }

  return createResult(200, { message: "User logged out successfully" });
};

const resolveProfileUpdateTargetId = (principal, requestedId) => {
  if (!principal?.id || !["user", "admin"].includes(principal.role)) {
    return null;
  }

  if (principal.role === "admin") {
    return requestedId || principal.id;
  }

  if (requestedId && String(requestedId) !== String(principal.id)) {
    return null;
  }

  return principal.id;
};

const updateUser = async (
  principal,
  { id: requestedId, username, email, password, currentPassword } = {},
) => {
  const targetId = resolveProfileUpdateTargetId(principal, requestedId);
  if (!targetId) {
    if (!principal?.id || !["user", "admin"].includes(principal.role)) {
      return createError(401, "Session expired.");
    }

    return createError(403, "You are not authorized to update this profile");
  }

  const user = await findUserById(targetId);
  if (!user) {
    return createError(404, "User not found");
  }

  if (!username && !email && !password) {
    return createError(400, "Please provide data to update");
  }

  if (email || password) {
    if (typeof currentPassword !== "string" || !currentPassword) {
      return createError(403, "Confirm your current password to update email or password.");
    }
    const actor = String(targetId) === String(principal.id) ? user : await findUserById(principal.id);
    if (!actor || !await actor.comparePassword(currentPassword)) {
      return createError(403, "Confirm your current password to update email or password.");
    }
  }

  if (username) user.username = username;
  if (email) user.email = normalizeEmail(email);
  if (password) {
    await revokeAllUserSessions(user._id);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.password = password;
  }

  await saveUser(user);

  return createResult(200, {
    message: "Profile updated successfully",
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
    },
  });
};

const deleteUser = async (email, principal) => {
  if (!email) {
    return createError(400, "Email is required");
  }

  const normalizedEmail = normalizeEmail(email);
  if (
    principal?.role === "admin" &&
    normalizedEmail === normalizeEmail(principal.email)
  ) {
    return createError(403, "Administrators cannot delete their own account");
  }

  const user = await deleteUserByEmail(normalizedEmail);
  if (!user) {
    return createError(400, "User does not exist");
  }

  return createResult(200, { message: "User deleted successfully" });
};

const listUsers = async ({ search = "", page = "1", limit = "20" }) => {
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const skip = (parsedPage - 1) * parsedLimit;

  const query = search
    ? {
        $or: [
          { username: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
        ],
      }
    : {};

  const [totalItems, users] = await Promise.all([
    countUsers(query),
    findUsers({ query, skip, limit: parsedLimit, sort: { createdAt: -1 } }).then((result) => result.items),
  ]);

  const totalPages = Math.max(Math.ceil(totalItems / parsedLimit), 1);

  return createResult(200, {
    currentPage: parsedPage,
    totalPages,
    totalItems,
    hasNextPage: parsedPage < totalPages,
    items: users,
  });
};

const updateUserStatus = async (id, suspended) => {
  const user = await findUserById(id);
  if (!user) {
    return createError(404, "User not found");
  }

  user.suspended = Boolean(suspended);
  await saveUser(user);

  return createResult(200, {
    message: user.suspended ? "User suspended successfully" : "User reactivated successfully",
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      verified: user.verified,
      suspended: user.suspended,
    },
  });
};

const updateUserRole = async (id, role) => {
  if (!role || !["user", "admin"].includes(role)) {
    return createError(400, "A valid role is required");
  }

  const user = await findUserById(id);
  if (!user) {
    return createError(404, "User not found");
  }

  user.role = role;
  await saveUser(user);

  return createResult(200, {
    message: "User role updated successfully",
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      verified: user.verified,
      suspended: user.suspended,
    },
  });
};

const getAdminStats = async () => {
  const [totalUsers, verifiedUsers, unverifiedUsers, totalPosts] = await Promise.all([
    countUsers(),
    countUsers({ verified: true }),
    countUsers({ verified: false }),
    countPosts(),
  ]);

  return createResult(200, {
    totalUsers,
    verifiedUsers,
    unverifiedUsers,
    totalPosts,
    totalComments: 0,
  });
};

export {
  buildVerificationTokenExpiry,
  registerUser,
  verifyUser,
  loginUser,
  logoutUser,
  updateUser,
  resolveProfileUpdateTargetId,
  deleteUser,
  listUsers,
  updateUserStatus,
  updateUserRole,
  getAdminStats,
};

export default {
  registerUser,
  verifyUser,
  loginUser,
  logoutUser,
  updateUser,
  deleteUser,
  listUsers,
  updateUserStatus,
  updateUserRole,
  getAdminStats,
};
