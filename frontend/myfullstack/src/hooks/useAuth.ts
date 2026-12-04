import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { UserProfile } from "../types.ts";
import {
  hasStoredSession,
  getStoredUser,
  handleSessionExpired,
} from "../services/sessionManager.ts";

export const useAuth = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserProfile | null>(getStoredUser);
  const [hasSession, setHasSession] = useState(hasStoredSession);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const syncState = () => {
      setUser(getStoredUser());
      setHasSession(hasStoredSession());
      setMessage("");
    };

    window.addEventListener("auth:state-changed", syncState);
    syncState();

    return () => {
      window.removeEventListener("auth:state-changed", syncState);
    };
  }, []);

  const signOut = () => {
    handleSessionExpired();
    setUser(null);
    setHasSession(false);
    setMessage("");
    navigate("/", { replace: true });
  };

  return { user, hasSession, message, signOut, setMessage };
};
