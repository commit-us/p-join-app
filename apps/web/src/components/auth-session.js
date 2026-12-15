"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GOOGLE_SESSION_CHANGE_PARAM } from "@pjoin/auth-contract";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation";
import { clearPrivateQueries } from "../lib/auth/private-queries";
import { AUTH_SESSION_QUERY_KEY, authSessionQueryOptions } from "../lib/auth/queries";
import { clearAuthenticated, markAuthenticated } from "../lib/auth/session-state";
import { AUTH_SESSION_CHANGE_KEY, notifyOtherTabsOfSessionChange } from "../lib/auth/session-sync";

async function commitUnauthenticated(queryClient, { expired = false, signedOut = false } = {}) {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: AUTH_SESSION_QUERY_KEY }),
    clearPrivateQueries(queryClient),
  ]);
  if (!expired) clearAuthenticated();
  queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, { user: null, expired, signedOut });
  if (!expired) notifyOtherTabsOfSessionChange("signed-out");
}

export function AuthSessionCacheBridge() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(GOOGLE_SESSION_CHANGE_PARAM) === "1") {
      url.searchParams.delete(GOOGLE_SESSION_CHANGE_PARAM);
      window.history.replaceState(window.history.state, "", url);
      notifyOtherTabsOfSessionChange("signed-in");
    }
    const filters = { queryKey: AUTH_SESSION_QUERY_KEY };
    // A delayed 401 can belong to a session that the browser has already replaced.
    const handleSessionExpired = () => {
      void queryClient.invalidateQueries({ ...filters, refetchType: "all" }, { cancelRefetch: false });
    };
    const handleHistoryNavigation = () => {
      void queryClient.invalidateQueries({ ...filters, refetchType: "all" });
    };
    const handlePageShow = (event) => {
      if (event.persisted) handleHistoryNavigation();
    };
    const handleSessionChange = (event) => {
      if (event.key !== AUTH_SESSION_CHANGE_KEY || !event.newValue) return;
      const signedOut = event.newValue.startsWith("signed-out:");
      if (signedOut) clearAuthenticated();
      // A pending check may have been sent with the cookie from before the change.
      void queryClient.cancelQueries(filters).then(() => queryClient.fetchQuery({
        ...authSessionQueryOptions({ signedOut }), staleTime: 0,
      })).catch(() => {
        // The session query exposes service failures to its observers.
      });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
    window.addEventListener("storage", handleSessionChange);
    window.addEventListener("popstate", handleHistoryNavigation);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
      window.removeEventListener("storage", handleSessionChange);
      window.removeEventListener("popstate", handleHistoryNavigation);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [queryClient]);

  return null;
}

export function useAuthSession({ select, verifyOnEntry = false } = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({ ...authSessionQueryOptions(), select, refetchOnMount: verifyOnEntry ? false : undefined });
  const { refetch } = query;
  const [isCheckingOnEntry, setIsCheckingOnEntry] = useState(verifyOnEntry);

  useLayoutEffect(() => {
    if (!verifyOnEntry) return;

    // Layout effects reconnect when Next.js restores a previously hidden page.
    let active = true;
    // 페이지 복원 시 유지된 로그인 상태를 사용하지 않도록,
    // 화면을 그리기 전에 세션 재검증 상태로 전환한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsCheckingOnEntry(true);
    void refetch({ cancelRefetch: false }).then(() => {
      if (active) setIsCheckingOnEntry(false);
    });
    return () => { active = false; };
  }, [refetch, verifyOnEntry]);
  const previousUserId = useRef();

  const setAuthenticatedUser = useCallback(async (user) => {
    await Promise.all([
      queryClient.cancelQueries({ queryKey: AUTH_SESSION_QUERY_KEY }),
      clearPrivateQueries(queryClient),
    ]);
    markAuthenticated();
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, { user, expired: false });
    notifyOtherTabsOfSessionChange("signed-in");
  }, [queryClient]);

  const updateAuthenticatedUser = useCallback((updates, expectedUserId) => {
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, (current) => current?.user &&
      (expectedUserId === undefined || current.user.id === expectedUserId)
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
    signedOut: query.data?.signedOut ?? false,
    isCheckingOnEntry: verifyOnEntry && isCheckingOnEntry,
    retry: refetch,
    setAuthenticatedUser,
    setUnauthenticated,
    status,
    updateAuthenticatedUser,
    user: query.data?.user ?? null,
  };
}
