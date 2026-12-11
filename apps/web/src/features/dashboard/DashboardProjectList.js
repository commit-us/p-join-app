"use client";

import { useEffect, useRef } from "react";
import DashboardListError from "./DashboardListError";
import DashboardListSkeleton from "./DashboardListSkeleton";
import styles from "./UserDashboard.module.css";

export const DASHBOARD_PAGE_SIZE = 6;
const LOAD_AHEAD_PX = 160;

export const dashboardListQueryOptions = {
  staleTime: 30_000,
  gcTime: 3 * 60_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  initialPageParam: null,
};

export function getDashboardNextCursor(cursor, pageParams) {
  return cursor && !pageParams.includes(cursor) ? cursor : undefined;
}

export default function DashboardProjectList({
  query, tab, loadingMessage, nextLoadingMessage, nextErrorMessage,
  paginationPaused = false, isPaginationBlocked, children,
}) {
  const listEndRef = useRef(null);
  const hasScrolled = useRef(false);
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = query;

  useEffect(() => {
    function recordScroll() {
      hasScrolled.current = true;
    }

    window.addEventListener("scroll", recordScroll, { passive: true });
    return () => window.removeEventListener("scroll", recordScroll);
  }, []);

  useEffect(() => {
    const listEnd = listEndRef.current;
    if (!listEnd || !hasNextPage || isFetching || isFetchNextPageError || paginationPaused) return;

    const scrollRoot = document.scrollingElement ?? document.documentElement;
    let requested = false;

    function loadIfNeeded() {
      if (requested || isPaginationBlocked?.()) return;

      const canScroll = scrollRoot.scrollHeight > scrollRoot.clientHeight;
      const nearListEnd = listEnd.getBoundingClientRect().top <= scrollRoot.clientHeight + LOAD_AHEAD_PX;
      if (canScroll && (!hasScrolled.current || !nearListEnd)) return;

      requested = true;
      void fetchNextPage({ cancelRefetch: false });
    }

    const observer = new IntersectionObserver(loadIfNeeded, { rootMargin: `0px 0px ${LOAD_AHEAD_PX}px 0px` });
    observer.observe(listEnd);
    window.addEventListener("scroll", loadIfNeeded, { passive: true });
    window.addEventListener("resize", loadIfNeeded);
    loadIfNeeded();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", loadIfNeeded);
      window.removeEventListener("resize", loadIfNeeded);
    };
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, paginationPaused, isPaginationBlocked]);

  if (query.isPending) {
    return <DashboardListSkeleton loadingMessage={loadingMessage} />;
  }

  if (query.isError && !query.data) {
    return (
      <DashboardListError tab={tab} onRetry={query.refetch} isRetrying={query.isFetching} />
    );
  }

  return (
    <>
      {children}
      {hasNextPage && (
        <>
          {query.isFetchingNextPage && (
            <DashboardListSkeleton loadingMessage={nextLoadingMessage} />
          )}
          <div ref={listEndRef} className={styles.listEnd} aria-hidden="true" />
          {query.isFetchNextPageError && (
            <div className={styles.listFeedback}>
              <p role="alert">{nextErrorMessage}</p>
              <button
                className={styles.secondaryButton}
                type="button"
                disabled={isFetching || paginationPaused}
                onClick={() => query.fetchNextPage({ cancelRefetch: false })}
              >
                다시 시도
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
