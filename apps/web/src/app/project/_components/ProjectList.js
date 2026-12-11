"use client";

import Image from "next/image";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { startTransition, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiPageErrorState } from "../../../components/page-error-state";
import { classifyPageError, PAGE_ERROR_KIND } from "../../../lib/api/page-error";
import { useToast } from "../../../components/toast/ToastProvider";
import { useAuthSession } from "../../../components/auth-session";
import { projectListQueryKey } from "../../../lib/api/project-list-query-keys";
import { getProjectTechnologies, updateProjectReaction } from "../../../lib/api/projects";
import { buildLoginHref } from "../../../lib/auth/navigation";
import { AUTH_SESSION_QUERY_KEY } from "../../../lib/auth/queries";
import styles from "../ProjectList.module.css";
import LoginPromptDialog from "./LoginPromptDialog";
import ProjectCard from "./ProjectCard";
import ProjectCardSkeleton from "./ProjectCardSkeleton";
import skeletonStyles from "./ProjectCardSkeleton.module.css";
import { ProjectListFilters } from "./ProjectListFilters";
import { ProjectListToolbar } from "./ProjectListToolbar";
import { fetchProjectListPage, prepareProjectListFirstPage, PROJECT_LIST_STALE_TIME_MS } from "./project-list-cache";
import { bookmarkMutationFilters, projectReactionMutationKey, updateBookmarkListCache } from "../../../lib/api/bookmark-cache";
import { updateProjectDetailReactionCache, updateProjectReactionCache } from "../../../lib/api/project-reaction-cache";

const BOOKMARK_INTENT_PARAM = "bookmarkIntent";
const BOOKMARK_INTENT_KEY = "pjoin:pending-bookmark";
const BOOKMARK_INTENT_TTL_MS = 15 * 60_000;
const MAX_SELECTED_TECHNOLOGIES = 10;

const technologyNames = [
  "React", "TypeScript", "JavaScript", "Next.js", "Node.js",
  "Python", "Java", "Spring Boot", "PostgreSQL", "Docker",
  "Vue.js", "Express", "FastAPI", "MySQL", "AWS", "React Native",
];

function readConditions(params) {
  const q = [...(params.get("q") ?? "").trim()].slice(0, 100).join("");
  const requestedTechnologies = new Set(params.getAll("tech"));
  const selected = technologyNames.filter(name => requestedTechnologies.has(name)).slice(0, MAX_SELECTED_TECHNOLOGIES);
  const sort = params.get("sort") === "likeCount_desc" ? "likeCount_desc" : "createdAt_desc";
  const status = params.get("recruitmentStatus");
  const recruitmentStatus = status === "open" || status === "closed" ? status : "all";
  return { q, selected, sort, recruitmentStatus };
}

function isServiceError(error) {
  const kind = classifyPageError(error);
  return kind === PAGE_ERROR_KIND.NETWORK || kind === PAGE_ERROR_KIND.TEMPORARY;
}

function applyPendingReaction(project, pending) {
  if (!pending || pending.id !== project.id) return project;
  if (pending.reaction === "bookmark") return { ...project, isBookmarked: pending.active };

  if (Boolean(project.isLiked) === pending.active) return project;
  return {
    ...project,
    isLiked: pending.active,
    likeCount: Math.max(0, project.likeCount + (pending.active ? 1 : -1)),
  };
}

export default function ProjectList() {
  const router = useRouter();
  const [searchPending, setSearchPending] = useState(false);
  const [resetVersion, resetSearch] = useReducer(value => value + 1, 0);
  const params = useSearchParams();
  const previewError = process.env.NODE_ENV === "development" ? params.get("previewError") : null;
  const queryClient = useQueryClient();
  const { status, user, retry: retrySession, isRefreshing: isSessionRefreshing } = useAuthSession({
    refetchOnMount: "always",
  });
  const loginRequired = status === "unauthenticated" || status === "unavailable" || previewError === "session";
  const canUsePersonalReactions = status === "authenticated" && !isSessionRefreshing && !loginRequired;
  const showToast = useToast();
  const [reactionMotion, setReactionMotion] = useState(null);

  useEffect(() => {
    if (!reactionMotion) return;
    const timer = setTimeout(() => setReactionMotion(null), 240);
    return () => clearTimeout(timer);
  }, [reactionMotion]);
  const [loginPrompt, setLoginPrompt] = useState(null);
  const reactionTrigger = useRef(null);
  const conditions = readConditions(params);
  const { q, selected, sort, recruitmentStatus } = conditions;

  const userId = user?.userId ?? user?.id ?? null;
  const scope = { status, userId };
  const technologies = useQuery({
    queryKey: ["project-tech-stacks", ""],
    queryFn: ({ signal }) => getProjectTechnologies(signal),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const technologiesFailed = technologies.isError && !technologies.data;
  const previewTechnologyRetry = process.env.NODE_ENV === "development" && params.get("previewTechRetry") === "1";
  const showTechnologyRetry = previewTechnologyRetry ||
    (!technologies.data && (technologiesFailed || technologies.errorUpdatedAt > 0));
  const technologyIdsByName = new Map(technologies.data?.map(({ name, techStackId }) => [name, techStackId]));
  const technologyIds = selected.map(name => technologyIdsByName.get(name) ?? null);
  const waitingForTechnologies = selected.length > 0 && technologies.isPending;
  const unavailableSelection = !technologies.isPending && technologyIds.includes(null);
  const queryEnabled = status !== "checking" && !waitingForTechnologies && !unavailableSelection;
  const queryKey = projectListQueryKey(scope, conditions, technologyIds);
  const projects = useInfiniteQuery({
    queryKey,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => fetchProjectListPage({
      q, technologyIds, sort, recruitmentStatus, cursor: pageParam, signal,
    }),
    getNextPageParam: (lastPage, _pages, _lastPageParam, pageParams) =>
      lastPage.nextCursor && !pageParams.includes(lastPage.nextCursor) ? lastPage.nextCursor : undefined,
    enabled: queryEnabled,
    retry: false,
    staleTime: PROJECT_LIST_STALE_TIME_MS,
    gcTime: 3 * 60_000,
  });

  const initialLoadError = queryEnabled && projects.isError && !projects.data ? projects.error : null;
  const blockingError = isServiceError(initialLoadError) ? initialLoadError
    : (status === "unavailable" && unavailableSelection && isServiceError(technologies.error) ? technologies.error : null);
  const deferTechnologyToast = status === "checking" ||
    (queryEnabled && projects.isPending);
  const lastTechnologyErrorAt = useRef(null);
  useEffect(() => {
    if (blockingError || deferTechnologyToast || !technologiesFailed ||
        lastTechnologyErrorAt.current === technologies.errorUpdatedAt) return;
    lastTechnologyErrorAt.current = technologies.errorUpdatedAt;
    showToast("기술 스택을 불러오지 못했습니다.", { tone: "error" });
  }, [blockingError, deferTechnologyToast, showToast, technologies.errorUpdatedAt, technologiesFailed]);

  const tail = useRef(null);
  const scrollIntent = useRef({ key: null, movedDown: false });
  const scrollKey = JSON.stringify(queryKey);
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = projects;
  const canAutoLoad = !searchPending && queryEnabled && hasNextPage && !isFetching && !projects.isError;

  useEffect(() => {
    if (scrollIntent.current.key !== scrollKey) {
      scrollIntent.current = { key: scrollKey, movedDown: false };
    }

    let previousY = window.scrollY;
    function recordScroll() {
      const currentY = window.scrollY;
      if (currentY > previousY) scrollIntent.current.movedDown = true;
      previousY = currentY;
    }

    window.addEventListener("scroll", recordScroll, { passive: true });
    return () => window.removeEventListener("scroll", recordScroll);
  }, [scrollKey]);

  useEffect(() => {
    if (!canAutoLoad || !tail.current) return;
    let nearEnd = false;

    function loadIfReady() {
      if (!nearEnd) return;

      const root = document.scrollingElement ?? document.documentElement;
      if (scrollIntent.current.movedDown || root.scrollHeight <= root.clientHeight) {
        void fetchNextPage({ cancelRefetch: false });
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      nearEnd = entry.isIntersecting;
      loadIfReady();
    }, { rootMargin: "0px 0px 120px 0px" });
    observer.observe(tail.current);
    window.addEventListener("scroll", loadIfReady, { passive: true });
    window.addEventListener("resize", loadIfReady);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", loadIfReady);
      window.removeEventListener("resize", loadIfReady);
    };
  }, [canAutoLoad, fetchNextPage, scrollKey]);

  const reaction = useMutation({
    mutationKey: projectReactionMutationKey(userId),
    mutationFn: updateProjectReaction,
    scope: { id: `project-list-reactions:${userId}` },
    onMutate: ({ id, reaction, active }) => {
      setReactionMotion(previous => ({
        id,
        reaction,
        name: active ? reaction + "-add" : "remove",
        sequence: (previous?.sequence ?? 0) + 1,
      }));
      return queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
    },
    onError: (_error, { id, reaction }) => {
      setReactionMotion(previous => previous?.id === id && previous.reaction === reaction ? null : previous);
      const label = reaction === "like" ? "좋아요" : "북마크";
      showToast(`${label} 변경에 실패했습니다`, { tone: "error" });
    },
    onSuccess: async (data, variables, sessionUser) => {
      const updates = [
        updateProjectDetailReactionCache(queryClient, variables, data, sessionUser),
        updateProjectReactionCache(queryClient, variables, data, sessionUser),
      ];
      if (variables.reaction === "bookmark" && typeof data?.isBookmarked === "boolean") {
        updates.push(
          updateBookmarkListCache(queryClient, variables.scope.userId, variables.id, data.isBookmarked, sessionUser),
        );
      }
      await Promise.all(updates);
    },
  });

  function updateConditions(query, technologies, {
    sort: nextSort, recruitmentStatus: nextRecruitmentStatus,
  } = {}) {
    const current = new URLSearchParams(window.location.search);
    const next = new URLSearchParams(current);
    next.delete("q");
    next.delete("tech");
    if (nextSort === "createdAt_desc") next.delete("sort");
    if (nextSort === "likeCount_desc") next.set("sort", nextSort);
    if (nextRecruitmentStatus === "all") next.delete("recruitmentStatus");
    if (nextRecruitmentStatus === "open" || nextRecruitmentStatus === "closed") {
      next.set("recruitmentStatus", nextRecruitmentStatus);
    }
    const keyword = [...query.trim()].slice(0, 100).join("");
    if (keyword) next.set("q", keyword);
    technologies.forEach(name => next.append("tech", name));
    const nextConditions = readConditions(next);
    const previousConditions = readConditions(current);
    if (previousConditions.q !== nextConditions.q || previousConditions.sort !== nextConditions.sort ||
        previousConditions.recruitmentStatus !== nextConditions.recruitmentStatus ||
        previousConditions.selected.join() !== nextConditions.selected.join()) {
      const nextTechnologyIds = nextConditions.selected.map(name => technologyIdsByName.get(name) ?? null);
      const nextQueryKey = projectListQueryKey(scope, nextConditions, nextTechnologyIds);
      prepareProjectListFirstPage(queryClient, nextQueryKey);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    const search = next.toString();
    if (search === current.toString()) return;
    const href = search ? `/project?${search}` : "/project";
    window.history.replaceState(null, "", href);
  }

  function resetFilters() {
    updateConditions(q, [], { recruitmentStatus: "all" });
  }

  function toggleTechnology(name) {
    if (selected.includes(name)) {
      updateConditions(q, selected.filter(item => item !== name));
      return;
    }
    if (selected.length >= MAX_SELECTED_TECHNOLOGIES) {
      showToast(`기술 스택은 최대 ${MAX_SELECTED_TECHNOLOGIES}개까지 선택할 수 있습니다.`, { tone: "error" });
      return;
    }
    updateConditions(q, [...selected, name]);
  }

  function resetConditions() {
    setSearchPending(false);
    resetSearch();
    updateConditions("", [], { sort: "createdAt_desc", recruitmentStatus: "all" });
  }

  const { mutate: submitReaction, isPending: reactionPending } = reaction;
  const bookmarkIntent = params.get(BOOKMARK_INTENT_PARAM);

  useEffect(() => {
    if (!canUsePersonalReactions || !bookmarkIntent || reactionPending) return;

    const url = new URL(window.location.href);
    if (url.searchParams.get(BOOKMARK_INTENT_PARAM) !== bookmarkIntent) return;
    url.searchParams.delete(BOOKMARK_INTENT_PARAM);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);

    let saved;
    try {
      saved = JSON.parse(window.sessionStorage.getItem(BOOKMARK_INTENT_KEY));
      if (saved?.token !== bookmarkIntent) return;
      window.sessionStorage.removeItem(BOOKMARK_INTENT_KEY);
    } catch {
      return;
    }

    if (typeof saved.projectId !== "string" || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      return;
    }

    submitReaction({
      id: saved.projectId,
      reaction: "bookmark",
      active: true,
      scope: { status, userId },
    });
  }, [bookmarkIntent, canUsePersonalReactions, reactionPending, status, submitReaction, userId]);

  function registerProject() {
    const destination = "/new-project";
    if (loginRequired) router.push(buildLoginHref(destination));
    else if (canUsePersonalReactions) router.push(destination);
  }

  function closeLoginPrompt() {
    const trigger = reactionTrigger.current;
    reactionTrigger.current = null;
    setLoginPrompt(null);
    if (trigger) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
  }

  function loginFromPrompt() {
    reactionTrigger.current = null;
    setLoginPrompt(null);
    if (!loginRequired || !loginPrompt) return;

    let { returnTo } = loginPrompt;
    if (loginPrompt.kind === "bookmark") {
      try {
        const token = window.crypto.randomUUID();
        const url = new URL(returnTo, window.location.origin);
        url.searchParams.set(BOOKMARK_INTENT_PARAM, token);
        window.sessionStorage.setItem(BOOKMARK_INTENT_KEY, JSON.stringify({
          token,
          projectId: loginPrompt.projectId,
          expiresAt: Date.now() + BOOKMARK_INTENT_TTL_MS,
        }));
        returnTo = url.pathname + url.search + url.hash;
      } catch {
        // Login remains available when session storage is unavailable.
      }
    }
    router.push(buildLoginHref(returnTo));
  }

  function reactToProject(project, kind, trigger) {
    if (reaction.isPending) return;
    if (loginRequired) {
      reactionTrigger.current = trigger;
      const { pathname, search } = window.location;
      setLoginPrompt({ kind, projectId: project.id, returnTo: pathname + search });
      return;
    }
    if (!canUsePersonalReactions) return;
    if (kind === "bookmark" && queryClient.isMutating(bookmarkMutationFilters(userId, project.id))) return;
    reaction.mutate({
      id: project.id,
      reaction: kind,
      active: !(kind === "like" ? project.isLiked : project.isBookmarked),
      scope,
    });
  }

  const showRefetchError = !searchPending && queryEnabled && projects.isRefetchError && !projects.isPlaceholderData;
  const error = !searchPending && queryEnabled && projects.isError && !isFetchNextPageError && !showRefetchError;
  const pages = projects.isPlaceholderData ? undefined : projects.data?.pages;
  const projectItems = useMemo(() => {
    const itemsById = new Map();
    for (const page of pages ?? []) {
      for (const item of page.items) {
        if (!itemsById.has(item.id)) itemsById.set(item.id, item);
      }
    }
    return [...itemsById.values()];
  }, [pages]);
  const pendingReaction = reaction.isPending && status === "authenticated" &&
    reaction.variables.scope.userId === userId ? reaction.variables : null;
  const showItems = !searchPending && projects.data && queryEnabled && !error;
  const items = showItems ? projectItems : undefined;
  const visibleItems = items?.map(project => {
    if (!canUsePersonalReactions) return { ...project, isLiked: false, isBookmarked: false };
    return applyPendingReaction(project, pendingReaction);
  });
  const isLoading = !error && !unavailableSelection && (searchPending || !queryEnabled || projects.isPending || projects.isPlaceholderData);
  const skeletonCount = isLoading || (!error && projects.isFetchingNextPage) ? 2 : 0;
  const isEmpty = !error && !isLoading && items?.length === 0;
  const hasConditions = q || selected.length > 0 || recruitmentStatus !== "all" || sort !== "createdAt_desc";

  if (blockingError) {
    return (
      <ApiPageErrorState
        error={blockingError}
        onRetry={() => Promise.all([
          status === "unavailable" && retrySession({ cancelRefetch: false }),
          technologiesFailed && technologies.refetch({ cancelRefetch: false }),
          queryEnabled && projects.refetch({ cancelRefetch: false }),
        ])}
      />
    );
  }

  return (
    <main className={styles.page}>
      <div className={styles.intro}>
        <h1>팀 프로젝트를 찾아보세요</h1>
        <p>관심 있는 프로젝트를 둘러보고, 함께 만들 팀원을 만나보세요.</p>
      </div>
      <LoginPromptDialog reaction={loginRequired ? loginPrompt?.kind : undefined} onClose={closeLoginPrompt} onLogin={loginFromPrompt} />
      <ProjectListToolbar
        sort={sort}
        onSortChange={value => updateConditions(q, selected, { sort: value })}
        query={q}
        resetVersion={resetVersion}
        onSearchPendingChange={setSearchPending}
        onSearch={value => startTransition(() => {
          const current = new URLSearchParams(window.location.search);
          updateConditions(value, current.getAll("tech"));
          setSearchPending(false);
        })}
        onRegister={registerProject}
      />
      <div className={styles.results}>
        <ProjectListFilters
          options={technologyNames}
          selected={selected}
          availableTechnologies={technologyIdsByName}
          showTechnologyRetry={showTechnologyRetry}
          technologyRetryPending={technologies.isFetching}
          onRetryTechnologies={() => void technologies.refetch({ cancelRefetch: false })}
          recruitmentStatus={recruitmentStatus}
          onRecruitmentChange={value => updateConditions(q, selected, { recruitmentStatus: value })}
          onToggle={toggleTechnology}
          onReset={resetFilters}
        />
        <div>
          {unavailableSelection && !technologiesFailed && (
            <div className={styles.feedback} role="alert">
              <p>선택한 기술 스택을 확인하지 못했습니다.</p>
              <button type="button" onClick={() => updateConditions(q, [])}>기술 스택 선택 해제</button>
            </div>
          )}
          {error && (
            <div className={styles.resultsPanel}>
              <span className={styles.resultsPanelIcon} aria-hidden="true">
                <Image src="/ic-alert-circle.svg" width={24} height={24} alt="" />
              </span>
              <div className={styles.resultsPanelMessage} role="alert">
                <h2>프로젝트를 불러오지 못했습니다</h2>
                <p>검색 조건을 유지했습니다. 네트워크 연결을 확인한 후 다시 시도하세요.</p>
              </div>
              <button
                type="button"
                className={styles.resultsPanelButton}
                disabled={isFetching}
                onClick={() => void projects.refetch()}
              >
                다시 시도
              </button>
            </div>
          )}
          <p className={skeletonStyles.loadingStatus} role="status">
            {skeletonCount > 0 && (isLoading ? "프로젝트를 불러오는 중입니다." : "프로젝트를 더 불러오는 중입니다.")}
          </p>

          {isEmpty && (
            <div className={styles.resultsPanel}>
              <span className={styles.resultsPanelIcon} aria-hidden="true">
                <Image src="/ic-search-slash.svg" width={24} height={24} alt="" />
              </span>
              <div className={styles.resultsPanelMessage} role="status">
                <h2>검색 결과가 없습니다</h2>
                <p>{q
                  ? <>‘{q}’에 대한 검색 결과가 없습니다. 다른 검색어로 검색해 보세요.</>
                  : "표시할 프로젝트가 없습니다."}</p>
              </div>
              {hasConditions && (
                <button type="button" className={styles.resultsPanelButton} onClick={resetConditions}>
                  검색 조건 초기화
                </button>
              )}
            </div>
          )}
          {(items?.length > 0 || skeletonCount > 0) && (
            <ul className={styles.cardGrid} aria-label="프로젝트 목록">
              {visibleItems?.map(project => (
                <li key={project.id}>
                  <ProjectCard project={project} motion={reactionMotion?.id === project.id ? reactionMotion : null} onReaction={(kind, trigger) => reactToProject(project, kind, trigger)} pending={reaction.isPending || (!loginRequired && !canUsePersonalReactions)} />
                </li>
              ))}
              {Array.from({ length: skeletonCount }, (_, index) => (
                <ProjectCardSkeleton key={`skeleton-${index}`} />
              ))}
            </ul>
          )}
          {queryEnabled && items && hasNextPage && <div ref={tail} className={styles.listTail} aria-hidden="true" />}
          {!isLoading && !error && (showRefetchError || isFetchNextPageError ||
            (previewError === "next-page" && visibleItems?.length > 0)) && (
            <div className={styles.nextPageRetry}>
              <p role="alert">{showRefetchError ? "프로젝트 목록을 갱신하지 못했습니다" : "추가 프로젝트를 불러오지 못했습니다"}</p>
              <button
                type="button"
                className={styles.technologyRetryButton}
                disabled={isFetching}
                onClick={() => {
                  if (showRefetchError) void projects.refetch({ cancelRefetch: false });
                  else void fetchNextPage({ cancelRefetch: false });
                }}
              >
                <Image src="/ic-refresh.svg" width={16} height={16} alt="" />
                다시 시도
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
