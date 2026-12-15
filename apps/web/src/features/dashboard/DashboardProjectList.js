"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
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
  paginationPaused = false, isPaginationBlocked, hasItems, children,
}) {
  const searchParams = useSearchParams();
  const previewNextPageError = process.env.NODE_ENV === "development" && hasItems &&
    searchParams.get("previewError") === "next-page";
  const listEndRef = useRef(null);
  const hasScrolled = useRef(false);
  const { data, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = query;
  const pageCount = data?.pages.length ?? 0;

  useEffect(() => {
    function recordScroll() {
      hasScrolled.current = true;
    }

    window.addEventListener("scroll", recordScroll, { passive: true });
    return () => window.removeEventListener("scroll", recordScroll);
  }, []);

  // Fast requests can append a page without a render where isFetching is true.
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
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, pageCount, paginationPaused, isPaginationBlocked]);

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
        </>
      )}
      {(isFetchNextPageError || previewNextPageError) && (
        <div className={styles.listFeedback}>
          <p role="alert">{nextErrorMessage}</p>
          <button
            className={styles.listRetryButton}
            type="button"
            disabled={isFetching || paginationPaused}
            onClick={() => {
              if (isFetchNextPageError) void fetchNextPage({ cancelRefetch: false });
            }}
          >
            <Image src="/ic-refresh.svg" width={16} height={16} alt="" />
            다시 시도
          </button>
        </div>
      )}
    </>
  );
}
