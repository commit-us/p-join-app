"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation";
import { AUTH_SESSION_QUERY_KEY, authSessionQueryOptions } from "../lib/auth/queries";
import { clearAuthenticated, markAuthenticated } from "../lib/auth/session-state";
import { CURRENT_PROFILE_QUERY_KEY, currentProfileQueryKey } from "../lib/profile/queries";

async function clearPrivateQueries(queryClient) {
  await queryClient.cancelQueries({ queryKey: CURRENT_PROFILE_QUERY_KEY });
  queryClient.removeQueries({ queryKey: CURRENT_PROFILE_QUERY_KEY });
}

async function clearPrivateQueriesForUser(queryClient, userId) {
  const queryKey = currentProfileQueryKey(userId);
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.removeQueries({ queryKey, exact: true });
}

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

export function useAuthSession() {
  const queryClient = useQueryClient();
  const query = useQuery(authSessionQueryOptions());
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

  useEffect(() => {
    if (!query.isSuccess) return;
    const nextUserId = query.data?.user?.id ?? null;
    const priorUserId = previousUserId.current;
    previousUserId.current = nextUserId;

    if (priorUserId && priorUserId !== nextUserId) {
      void clearPrivateQueriesForUser(queryClient, priorUserId);
    }
    if (!nextUserId) void clearPrivateQueries(queryClient);
  }, [query.data?.user?.id, query.isSuccess, queryClient]);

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
