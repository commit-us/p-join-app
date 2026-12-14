"use client";

import { useInfiniteQuery, useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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
import ProjectDescriptionExcerpt from "../projects/ProjectDescriptionExcerpt";
import DashboardCardStatus from "./DashboardCardStatus";
import DashboardProjectList, { DASHBOARD_PAGE_SIZE, dashboardListQueryOptions, getDashboardNextCursor } from "./DashboardProjectList";
import { getKoreaDate, getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

async function getBookmarks({ pageParam, signal }) {
  const params = new URLSearchParams({ limit: String(DASHBOARD_PAGE_SIZE) });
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
        <ProjectDescriptionExcerpt className={styles.cardDescription}>{project.description}</ProjectDescriptionExcerpt>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(project, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        {isBookmarked && <DashboardCardStatus status="bookmarked" />}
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
  const [retainedProjectIds, setRetainedProjectIds] = useState(() => new Set());
  const queryClient = useQueryClient();
  const isUpdatingBookmarks = useIsMutating(bookmarkMutationFilters(userId)) > 0;
  const queryKey = meBookmarksQueryKey(userId);
  const query = useInfiniteQuery({
    ...dashboardListQueryOptions,
    queryKey,
    enabled: Boolean(userId),
    refetchOnMount: (cachedQuery) => {
      if (queryClient.isMutating(bookmarkMutationFilters(userId))) return false;
      // A later page fetch updates freshness even though earlier rows still need server ordering.
      const hasChangedRows = cachedQuery.state.data?.pages.some(page =>
        page.data.some(project => typeof project.isBookmarked === "boolean"),
      );
      return hasChangedRows ? "always" : true;
    },
    queryFn: getBookmarks,
    getNextPageParam: (lastPage, _pages, _lastPageParam, pageParams) => {
      const cursor = lastPage.meta.nextCursor;
      return getDashboardNextCursor(cursor, pageParams);
    },
  });
  const isPaginationBlocked = useCallback(
    () => queryClient.isMutating(bookmarkMutationFilters(userId)) > 0,
    [queryClient, userId],
  );

  function retainProject(projectId) {
    setRetainedProjectIds(ids => ids.has(projectId) ? ids : new Set([...ids, projectId]));
  }

  const bookmarks = query.data?.pages.flatMap(page =>
    page.data.filter(project => project.isBookmarked !== false || retainedProjectIds.has(project.projectId)),
  ) ?? [];
  const today = getKoreaDate();

  return (
    <DashboardProjectList
      query={query}
      tab="bookmarks"
      loadingMessage="북마크를 불러오는 중입니다."
      nextLoadingMessage="다음 북마크를 불러오는 중입니다."
      nextErrorMessage="다음 북마크 목록을 불러오지 못했습니다"
      hasItems={bookmarks.length > 0}
      paginationPaused={isUpdatingBookmarks}
      isPaginationBlocked={isPaginationBlocked}
    >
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
    </DashboardProjectList>
  );
}
