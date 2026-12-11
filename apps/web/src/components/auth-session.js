"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation";
import { clearPrivateQueries } from "../lib/auth/private-queries";
import { AUTH_SESSION_QUERY_KEY, authSessionQueryOptions } from "../lib/auth/queries";
import { clearAuthenticated, markAuthenticated } from "../lib/auth/session-state";

async function commitUnauthenticated(queryClient, { expired = false } = {}) {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: AUTH_SESSION_QUERY_KEY }),
    clearPrivateQueries(queryClient),
  ]);
  if (!expired) clearAuthenticated();
  queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, { user: null, expired });
}

export function AuthSessionCacheBridge() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const handleSessionExpired = () => {
      void commitUnauthenticated(queryClient, { expired: true });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
  }, [queryClient]);

  return null;
}

export function useAuthSession({ select } = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({ ...authSessionQueryOptions(), select });
  const previousUserId = useRef();

  const setAuthenticatedUser = useCallback(async (user) => {
    await Promise.all([
      queryClient.cancelQueries({ queryKey: AUTH_SESSION_QUERY_KEY }),
      clearPrivateQueries(queryClient),
    ]);
    markAuthenticated();
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, { user, expired: false });
  }, [queryClient]);

  const updateAuthenticatedUser = useCallback((updates) => {
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, (current) => current?.user
      ? { ...current, user: { ...current.user, ...updates } }
      : current);
  }, [queryClient]);

  const setUnauthenticated = useCallback(
    (options) => commitUnauthenticated(queryClient, options),
    [queryClient],
  );

  const userId = query.data?.user?.userId ?? query.data?.user?.id ?? null;

  useEffect(() => {
    if (!query.isSuccess) return;
    const priorUserId = previousUserId.current;
    previousUserId.current = userId;

    if (!userId) {
      void clearPrivateQueries(queryClient);
    } else if (priorUserId && priorUserId !== userId) {
      void clearPrivateQueries(queryClient, priorUserId);
    }
  }, [userId, query.isSuccess, queryClient]);

  const status = query.isPending
    ? "checking"
    : query.isError
      ? "unavailable"
      : query.data?.user
        ? "authenticated"
        : "unauthenticated";

  return {
    expired: query.data?.expired ?? false,
    retry: query.refetch,
    setAuthenticatedUser,
    setUnauthenticated,
    status,
    updateAuthenticatedUser,
    user: query.data?.user ?? null,
  };
}
