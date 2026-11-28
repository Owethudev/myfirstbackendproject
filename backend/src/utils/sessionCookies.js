export const SESSION_COOKIE_NAME = "snpl_session";

export const getSessionCookieOptions = (maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  path: "/",
  ...(typeof maxAge === "number" ? { maxAge } : {}),
});

export const readCookie = (cookieHeader, name) => {
  if (typeof cookieHeader !== "string") return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
};

export const setSessionCookie = (res, token, maxAge) => {
  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(maxAge));
};

export const clearSessionCookie = (res) => {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
};
