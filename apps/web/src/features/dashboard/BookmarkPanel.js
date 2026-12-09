"use client";

import { useInfiniteQuery, useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import { useToast } from "../../components/toast/ToastProvider";
import { ApiClientError, apiRequest } from "../../lib/api/client";
import { authenticatedMutation } from "../../lib/auth/client";
import DashboardListError from "./DashboardListError";
import DashboardListSkeleton from "./DashboardListSkeleton";
import { getKoreaDate, getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

const PAGE_SIZE = 6;
const LOAD_AHEAD_PX = 160;

async function getBookmarks({ pageParam, signal }) {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (pageParam) params.set("cursor", pageParam);
  const payload = await apiRequest(`/api/me/bookmarks?${params}`, { signal, cache: "no-store" });
  const nextCursor = payload?.meta?.nextCursor;

  if (!Array.isArray(payload?.data) || (nextCursor !== null && typeof nextCursor !== "string")) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "북마크 목록 응답 형식이 올바르지 않습니다.");
  }

  return payload;
}

function BookmarkCard({ project, today, bookmarksQueryKey }) {
  const projectId = encodeURIComponent(project.projectId);
  const href = `/project/${projectId}`;
  const [isBookmarked, setIsBookmarked] = useState(true);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const mounted = useRef(false);
  const mutationKey = [...bookmarksQueryKey, project.projectId, "toggle"];
  const isUpdating = useIsMutating({ mutationKey, exact: true }) > 0;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: async (nextIsBookmarked) => {
      const method = nextIsBookmarked ? "PUT" : "DELETE";
      const payload = await authenticatedMutation(`/api/projects/${projectId}/bookmark`, undefined, { method });
      if (payload?.data?.isBookmarked !== nextIsBookmarked) {
        throw new ApiClientError(200, "INVALID_RESPONSE", "북마크 변경 응답이 올바르지 않습니다.");
      }
    },
    onMutate: (nextIsBookmarked) => {
      setIsBookmarked(nextIsBookmarked);
      return isBookmarked;
    },
    onError: (_error, nextIsBookmarked, previous) => {
      setIsBookmarked(previous);
      showToast(nextIsBookmarked ? "북마크를 등록하지 못했습니다." : "북마크를 해제하지 못했습니다.", { tone: "error" });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: bookmarksQueryKey,
        exact: true,
        refetchType: mounted.current ? "none" : "active",
      });
    },
  });

  return (
    <article className={styles.card}>
      <div className={styles.cardContent}>
        <h2><Link className={styles.cardLink} href={href} prefetch={false}>{project.title}</Link></h2>
        <p className={styles.cardDescription}>{project.description}</p>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(project, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        {isBookmarked && (
          <span className={styles.cardStatus}>
            <Image src="/ic-bookmark-outline.svg" alt="" width={16} height={16} />
            북마크
          </span>
        )}
        <button
          className={`${styles.secondaryButton} ${styles.cardAction}`}
          type="button"
          disabled={isUpdating}
          onClick={() => mutate(!isBookmarked)}
        >
          {isBookmarked ? "북마크 해제" : "북마크 등록"}
        </button>
      </div>
    </article>
  );
}

export default function BookmarkPanel({ children }) {
  const { user } = useAuthSession();
  const listEndRef = useRef(null);
  const bookmarksQueryKey = ["bookmarks", "me", user?.id];
  const query = useInfiniteQuery({
    queryKey: bookmarksQueryKey,
    enabled: Boolean(user?.id),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: getBookmarks,
    initialPageParam: null,
    getNextPageParam: (lastPage, _pages, _lastPageParam, pageParams) => {
      const cursor = lastPage.meta.nextCursor;
      return cursor && !pageParams.includes(cursor) ? cursor : undefined;
    },
  });
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = query;

  useEffect(() => {
    const listEnd = listEndRef.current;
    if (!listEnd || !hasNextPage || isFetching || isFetchNextPageError) return;

    const scrollRoot = document.scrollingElement ?? document.documentElement;
    let hasScrolled = false;
    let requested = false;

    function loadIfNeeded() {
      if (requested) return;

      const canScroll = scrollRoot.scrollHeight > scrollRoot.clientHeight;
      const nearListEnd = listEnd.getBoundingClientRect().top <= scrollRoot.clientHeight + LOAD_AHEAD_PX;
      if (canScroll && (!hasScrolled || !nearListEnd)) return;

      requested = true;
      void fetchNextPage({ cancelRefetch: false });
    }

    function handleScroll() {
      hasScrolled = true;
      loadIfNeeded();
    }

    const observer = new IntersectionObserver(loadIfNeeded, { rootMargin: `0px 0px ${LOAD_AHEAD_PX}px 0px` });
    observer.observe(listEnd);
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", loadIfNeeded);
    loadIfNeeded();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", loadIfNeeded);
    };
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError]);

  if (query.isPending) {
    return <DashboardListSkeleton loadingMessage="북마크를 불러오는 중입니다." />;
  }

  if (query.isError && !query.data) {
    return (
      <DashboardListError tab="bookmarks" onRetry={query.refetch} isRetrying={query.isFetching} />
    );
  }

  const bookmarks = query.data.pages.flatMap((page) => page.data);
  const today = getKoreaDate();

  return (
    <>
      {bookmarks.length ? bookmarks.map((project) => (
        <BookmarkCard key={project.projectId} project={project} today={today} bookmarksQueryKey={bookmarksQueryKey} />
      )) : children}
      {query.hasNextPage && (
        <>
          {query.isFetchingNextPage && (
            <DashboardListSkeleton loadingMessage="다음 북마크를 불러오는 중입니다." />
          )}
          <div ref={listEndRef} className={styles.listEnd} aria-hidden="true" />
          {query.isFetchNextPageError && (
            <div className={styles.listFeedback}>
              <p role="alert">다음 북마크 목록을 불러오지 못했습니다.</p>
              <button
                className={styles.secondaryButton}
                type="button"
                disabled={query.isFetching}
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
