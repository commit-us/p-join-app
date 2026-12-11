"use client";

import { useInfiniteQuery, useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import { useToast } from "../../components/toast/ToastProvider";
import { ApiClientError, apiRequest } from "../../lib/api/client";
import {
  bookmarkMutationFilters,
  isCurrentReactionUser,
  meBookmarksQueryKey,
  projectReactionMutationKey,
  updateBookmarkListItem,
} from "../../lib/api/bookmark-cache";
import { updateProjectDetailReactionCache, updateProjectReactionCache } from "../../lib/api/project-reaction-cache";
import { updateProjectReaction } from "../../lib/api/projects";
import { AUTH_SESSION_QUERY_KEY } from "../../lib/auth/queries";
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

function BookmarkCard({ project, today, userId, queryKey, retainProject }) {
  const { projectId } = project;
  const href = `/project/${encodeURIComponent(projectId)}`;
  const isBookmarked = project.isBookmarked !== false;
  const queryClient = useQueryClient();
  const showToast = useToast();
  const mounted = useRef(false);
  const isUpdating = useIsMutating(bookmarkMutationFilters(userId, projectId)) > 0;

  const filters = { queryKey, exact: true };
  const getBookmarkQuery = () => queryClient.getQueryCache().find(filters);
  const isCurrentQuery = ({ query, sessionUser }) =>
    Boolean(query) && getBookmarkQuery() === query && isCurrentReactionUser(queryClient, userId, sessionUser);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const { mutate } = useMutation({
    mutationKey: projectReactionMutationKey(userId),
    mutationFn: async (variables) => {
      if (!isCurrentReactionUser(queryClient, userId, variables.sessionUser)) {
        throw new ApiClientError(401, "UNAUTHENTICATED", "북마크 변경을 요청한 세션이 만료되었습니다.");
      }
      const result = await updateProjectReaction(variables);
      if (result?.isBookmarked !== variables.active) {
        throw new ApiClientError(200, "INVALID_RESPONSE", "북마크 변경 응답이 올바르지 않습니다.");
      }
      return result;
    },
    onMutate: async ({ active, sessionUser }) => {
      const context = { query: getBookmarkQuery(), sessionUser };
      if (!isCurrentQuery(context)) return;
      await queryClient.cancelQueries(filters);
      if (!isCurrentQuery(context)) return;
      if (!active && mounted.current) retainProject(projectId);
      const previous = updateBookmarkListItem(context.query, projectId, active);
      return { ...context, previous };
    },
    onError: (_error, { active }, context) => {
      if (!context || !isCurrentQuery(context)) return;
      if (context.previous) {
        updateBookmarkListItem(context.query, projectId, context.previous.isBookmarked);
      }
      showToast(active ? "북마크를 등록하지 못했습니다." : "북마크를 해제하지 못했습니다.", { tone: "error" });
    },
    onSuccess: async (result, variables, context) => {
      if (!context) return;
      let refreshBookmarks;
      if (isCurrentQuery(context)) {
        await queryClient.cancelQueries(filters);
        if (isCurrentQuery(context)) {
          updateBookmarkListItem(context.query, projectId, result.isBookmarked);
          const keepCurrentOrder = mounted.current || queryClient.isMutating(bookmarkMutationFilters(userId)) > 1;
          refreshBookmarks = queryClient.invalidateQueries({
            ...filters,
            refetchType: keepCurrentOrder ? "none" : "active",
          });
        }
      }
      await Promise.all([
        refreshBookmarks,
        updateProjectDetailReactionCache(queryClient, variables, result, context.sessionUser),
        updateProjectReactionCache(queryClient, variables, result, context.sessionUser),
      ]);
    },
  });

  function toggleBookmark() {
    if (queryClient.isMutating(bookmarkMutationFilters(userId, projectId))) return;
    mutate({
      id: projectId,
      reaction: "bookmark",
      active: !isBookmarked,
      scope: { status: "authenticated", userId },
      sessionUser: queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user,
    });
  }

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
          onClick={toggleBookmark}
        >
          {isBookmarked ? "북마크 해제" : "북마크 등록"}
        </button>
      </div>
    </article>
  );
}

export default function BookmarkPanel({ children }) {
  const { user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  return <BookmarkList key={userId} userId={userId}>{children}</BookmarkList>;
}

function BookmarkList({ children, userId }) {
  const listEndRef = useRef(null);
  const hasScrolled = useRef(false);
  const [retainedProjectIds, setRetainedProjectIds] = useState(() => new Set());
  const queryClient = useQueryClient();
  const isUpdatingBookmarks = useIsMutating(bookmarkMutationFilters(userId)) > 0;
  const queryKey = meBookmarksQueryKey(userId);
  const query = useInfiniteQuery({
    queryKey,
    enabled: Boolean(userId),
    staleTime: 30_000,
    gcTime: 3 * 60_000,
    refetchOnMount: (cachedQuery) => {
      if (queryClient.isMutating(bookmarkMutationFilters(userId))) return false;
      // A later page fetch updates freshness even though earlier rows still need server ordering.
      const hasChangedRows = cachedQuery.state.data?.pages.some(page =>
        page.data.some(project => typeof project.isBookmarked === "boolean"),
      );
      return hasChangedRows ? "always" : true;
    },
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

  function retainProject(projectId) {
    setRetainedProjectIds(ids => ids.has(projectId) ? ids : new Set([...ids, projectId]));
  }

  useEffect(() => {
    function recordScroll() {
      hasScrolled.current = true;
    }

    window.addEventListener("scroll", recordScroll, { passive: true });
    return () => window.removeEventListener("scroll", recordScroll);
  }, []);

  useEffect(() => {
    const listEnd = listEndRef.current;
    if (!listEnd || !hasNextPage || isFetching || isFetchNextPageError || isUpdatingBookmarks) return;

    const scrollRoot = document.scrollingElement ?? document.documentElement;
    let requested = false;

    function loadIfNeeded() {
      if (requested || queryClient.isMutating(bookmarkMutationFilters(userId))) return;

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
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, isUpdatingBookmarks, queryClient, userId]);

  if (query.isPending) {
    return <DashboardListSkeleton loadingMessage="북마크를 불러오는 중입니다." />;
  }

  if (query.isError && !query.data) {
    return (
      <DashboardListError tab="bookmarks" onRetry={query.refetch} isRetrying={query.isFetching} />
    );
  }

  const bookmarks = query.data.pages.flatMap(page =>
    page.data.filter(project => project.isBookmarked !== false || retainedProjectIds.has(project.projectId)),
  );
  const today = getKoreaDate();

  return (
    <>
      {bookmarks.length ? bookmarks.map((project) => (
        <BookmarkCard
          key={project.projectId}
          project={project}
          today={today}
          userId={userId}
          queryKey={queryKey}
          retainProject={retainProject}
        />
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
                disabled={query.isFetching || isUpdatingBookmarks}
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
