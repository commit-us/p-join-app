"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiClientError } from "../lib/api/client";
import { getCurrentUser } from "../lib/auth/client";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation";
import { markAuthenticated, wasAuthenticated } from "../lib/auth/session-state";

const AuthSessionContext = createContext(null);

async function inspectSession() {
  try {
    const payload = await getCurrentUser({ notifyOnUnauthenticated: false });
    markAuthenticated();
    return { status: "authenticated", user: payload?.data ?? null, expired: false };
  } catch (error) {
    if (error instanceof ApiClientError && error.code === "UNAUTHENTICATED") {
      return { status: "unauthenticated", user: null, expired: wasAuthenticated() };
    }
    return { status: "unavailable", user: null, expired: false };
  }
}

export function AuthSessionProvider({ children }) {
  const [session, setSession] = useState({ status: "checking", user: null, expired: false });

  const retry = useCallback(async () => {
    setSession({ status: "checking", user: null, expired: false });
    setSession(await inspectSession());
  }, []);

  const setAuthenticatedUser = useCallback((user) => {
    markAuthenticated();
    setSession({ status: "authenticated", user, expired: false });
  }, []);

  const updateAuthenticatedUser = useCallback((updates) => {
    setSession((current) => current.status === "authenticated"
      ? { ...current, user: { ...current.user, ...updates } }
      : current);
  }, []);

  const setUnauthenticated = useCallback(({ expired = false } = {}) => {
    setSession({ status: "unauthenticated", user: null, expired });
  }, []);

  useEffect(() => {
    let active = true;
    inspectSession().then((result) => {
      if (active) setSession(result);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const handleSessionExpired = () => setUnauthenticated({ expired: true });
    window.addEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
  }, [setUnauthenticated]);

  const value = useMemo(() => ({
    ...session,
    retry,
    setAuthenticatedUser,
    setUnauthenticated,
    updateAuthenticatedUser,
  }), [retry, session, setAuthenticatedUser, setUnauthenticated, updateAuthenticatedUser]);

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession() {
  const session = useContext(AuthSessionContext);
  if (!session) throw new Error("useAuthSession must be used within AuthSessionProvider");
  return session;
}
