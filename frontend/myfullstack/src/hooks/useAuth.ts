import { useEffect, useState } from "react";
import type { UserProfile } from "../types.ts";
import {
  getSessionMessage,
  hasStoredSession,
  getStoredUser,
  handleSessionExpired,
} from "../services/sessionManager.ts";

export const useAuth = () => {
  const [user, setUser] = useState<UserProfile | null>(getStoredUser);
  const [hasSession, setHasSession] = useState(hasStoredSession);
  const [message, setMessage] = useState(getSessionMessage);

  useEffect(() => {
    const syncState = () => {
      setUser(getStoredUser());
      setHasSession(hasStoredSession());
      setMessage(getSessionMessage());
    };

    window.addEventListener("auth:state-changed", syncState);
    syncState();

    return () => {
      window.removeEventListener("auth:state-changed", syncState);
    };
  }, []);

  const signOut = (reason = "Your session has expired. Please log in again.") => {
    handleSessionExpired(reason);
    setUser(null);
    setHasSession(false);
    setMessage(reason);
    if (window.location.pathname !== "/") {
      window.location.assign("/");
    }
  };

  return { user, hasSession, message, signOut, setMessage };
};
