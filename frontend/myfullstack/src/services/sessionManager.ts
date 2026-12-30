import type { UserProfile } from "../types.ts";

const USER_STORAGE_KEY = "snpl_user";
const TOKEN_STORAGE_KEY = "snpl_token";
const SESSION_ID_STORAGE_KEY = "snpl_session_id";
const SESSION_MARKER_KEY = "snpl_cookie_session";
const SESSION_REVISION_KEY = "snpl_session_revision";
let sessionRevision = 0;
const SESSION_EXPIRED_EVENT = "auth:session-expired";

const safeStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      console.error("failed reading storage key", key, error);
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      console.error("failed writing storage key", key, error);
    }
  },
  remove(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      console.error("failed removing storage key", key, error);
    }
  },
};

export const getStoredUser = (): UserProfile | null => {
  const raw = safeStorage.get(USER_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as UserProfile;
  } catch (error) {
    console.error("failed parsing stored user", error);
    safeStorage.remove(USER_STORAGE_KEY);
    return null;
  }
};

export const getStoredToken = (): string | null => safeStorage.get(TOKEN_STORAGE_KEY);

export const clearLegacySessionCredentials = () => {
  safeStorage.remove(TOKEN_STORAGE_KEY);
  safeStorage.remove(SESSION_ID_STORAGE_KEY);
  if (safeStorage.get(USER_STORAGE_KEY)) {
    safeStorage.set(SESSION_MARKER_KEY, "1");
  }
  window.dispatchEvent(new Event("auth:state-changed"));
};

export const hasStoredSession = (): boolean =>
  safeStorage.get(SESSION_MARKER_KEY) === "1" || Boolean(getStoredToken());

const advanceSessionRevision = () => {
  sessionRevision += 1;
  // Non-sensitive revision also detects a new sign-in in another browser tab.
  const storedRevision = Number(safeStorage.get(SESSION_REVISION_KEY)) || 0;
  safeStorage.set(SESSION_REVISION_KEY, String(storedRevision + 1));
};

// A profile refresh or legacy credential migration does not create a new
// session. This non-secret identity changes only across authentication boundaries.
export const getSessionIdentity = () => JSON.stringify([
  sessionRevision,
  safeStorage.get(SESSION_REVISION_KEY),
  getStoredUser()?.id,
  hasStoredSession(),
]);

// A request may complete after a logout, a new login, or a change of member.
// Only let the matching session change stored authentication state.
export const captureSessionBoundary = () => {
  const readBoundary = () => [
    sessionRevision,
    safeStorage.get(SESSION_REVISION_KEY),
    getStoredUser()?.id,
    hasStoredSession(),
    getStoredToken(),
    safeStorage.get(SESSION_ID_STORAGE_KEY),
  ] as const;
  const original = readBoundary();
  return () => readBoundary().every((value, index) => value === original[index]);
};

export const persistAuthState = (user: UserProfile | null, options: { newSession?: boolean } = {}) => {
  if (options.newSession || getStoredUser()?.id !== user?.id || !hasStoredSession()) {
    advanceSessionRevision();
  }
  if (user) {
    safeStorage.set(USER_STORAGE_KEY, JSON.stringify(user));
    safeStorage.set(SESSION_MARKER_KEY, "1");
  } else {
    safeStorage.remove(USER_STORAGE_KEY);
    safeStorage.remove(SESSION_MARKER_KEY);
  }

  clearLegacySessionCredentials();
};

export const clearAuthState = () => {
  advanceSessionRevision();
  safeStorage.remove(USER_STORAGE_KEY);
  safeStorage.remove(TOKEN_STORAGE_KEY);
  safeStorage.remove(SESSION_ID_STORAGE_KEY);
  safeStorage.remove(SESSION_MARKER_KEY);
  window.dispatchEvent(new Event("auth:state-changed"));
};

export const handleSessionExpired = () => {
  clearAuthState();
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
};

export const isAuthenticated = (): boolean => Boolean(getStoredUser() && hasStoredSession());
