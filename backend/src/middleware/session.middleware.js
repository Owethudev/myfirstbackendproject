import { User } from "../models/user.model.js";
import { getActiveSession } from "../services/session.service.js";
import { verifyAccessToken } from "../utils/auth.js";
import {
  readCookie,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "../utils/sessionCookies.js";

const resolveSessionCredential = (req) => {
  const cookieToken = readCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) return { token: cookieToken, source: "cookie" };

  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(" ");
  if (scheme !== "Bearer" || !token) return { invalid: true };
  return { token, source: "legacy-bearer" };
};

// Security middleware
const sessionMiddleware = async (req, res, next) => {
  const credential = resolveSessionCredential(req);
  if (!credential) {
    req.user = null;
    req.session = null;
    return next();
  }

  if (credential.invalid) {
    return res.status(401).json({ success: false, message: "Session expired." });
  }

  try {
    const decoded = verifyAccessToken(credential.token);
    const activeSession = await getActiveSession(decoded.jti, decoded.id);

    if (!activeSession) {
      return res.status(401).json({ success: false, message: "Session expired." });
    }

    const user = await User.findById(decoded.id).select("-password -verificationToken -resetPasswordToken -resetPasswordExpires");
    if (!user) {
      return res.status(401).json({ success: false, message: "Session expired." });
    }

    if (user.suspended) {
      return res.status(401).json({ success: false, message: "Account suspended." });
    }

    req.user = {
      ...decoded,
      role: user.role,
      username: user.username,
      email: user.email,
      suspended: user.suspended,
    };
    req.session = activeSession;
    req.authSource = credential.source;
    if (credential.source === "legacy-bearer") {
      const maxAge = Math.max(0, decoded.exp * 1000 - Date.now());
      setSessionCookie(res, credential.token, maxAge);
    }
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, message: "Session expired." });
  }
};

export { resolveSessionCredential };

export default sessionMiddleware;
