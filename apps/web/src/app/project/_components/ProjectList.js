"use client";

import Image from "next/image";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "../../../components/toast/ToastProvider";
import { useAuthSession } from "../../../components/auth-session";
import { getProjectTechnologies, getProjects, updateProjectReaction } from "../../../lib/api/projects";
import { buildLoginHref } from "../../../lib/auth/navigation";
import styles from "../ProjectList.module.css";
import LoginPromptDialog from "./LoginPromptDialog";
import ProjectCard from "./ProjectCard";
import ProjectCardSkeleton from "./ProjectCardSkeleton";
import skeletonStyles from "./ProjectCardSkeleton.module.css";
import { ProjectListFilters } from "./ProjectListFilters";
import { ProjectListToolbar } from "./ProjectListToolbar";

const BOOKMARK_INTENT_PARAM = "bookmarkIntent";
const BOOKMARK_INTENT_KEY = "pjoin:pending-bookmark";
const BOOKMARK_INTENT_TTL_MS = 15 * 60_000;

const technologyNames = [
  "Python", "FastAPI", "React", "TypeScript", "Next.js",
  "GitHub", "Vue.js", "Node.js", "Supabase", "Figma",
];

function normalizeTechnology(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^vuejs$/, "vue");
}

function readConditions(params) {
  const q = [...(params.get("q") ?? "").trim()].slice(0, 100).join("");
  const selected = technologyNames.filter(name => params.getAll("tech").includes(name));
  const sort = params.get("sort") === "likeCount_desc" ? "likeCount_desc" : "createdAt_desc";
  return { q, selected, sort };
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
  const [recruitmentStatus, setRecruitmentStatus] = useState("all");
  const [resetVersion, resetSearch] = useReducer(value => value + 1, 0);
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { status, user } = useAuthSession();
  const showToast = useToast();
  const [reactionMotion, setReactionMotion] = useState(null);

  useEffect(() => {
    if (!reactionMotion) return;
    const timer = setTimeout(() => setReactionMotion(null), 240);
    return () => clearTimeout(timer);
  }, [reactionMotion]);
  const [loginPrompt, setLoginPrompt] = useState(null);
  const reactionTrigger = useRef(null);
  const [{ q, selected, sort }, setConditions] = useState(() => readConditions(params));

  useEffect(() => {
    function restoreConditions() {
      setConditions(readConditions(new URLSearchParams(window.location.search)));
    }
    window.addEventListener("popstate", restoreConditions);
    return () => window.removeEventListener("popstate", restoreConditions);
  }, []);

  const catalog = useQuery({
    queryKey: ["project-technologies"],
    queryFn: ({ signal }) => getProjectTechnologies(signal),
    staleTime: 300_000,
    retry: false,
  });
  const idsByName = new Map(catalog.data?.map(({ name, techStackId }) => [
    normalizeTechnology(name), techStackId,
  ]));
  const technologyIds = selected.map(name => idsByName.get(normalizeTechnology(name))).filter(Boolean);
  const missingTechnology = catalog.isSuccess && technologyIds.length !== selected.length;
  const userId = user?.userId ?? user?.id ?? null;
  const scope = ["projects", status, userId];
  const waitingForTechnologies = selected.length > 0 && !catalog.isSuccess;
  const queryEnabled = status !== "checking" && !waitingForTechnologies && !missingTechnology;
  const queryKey = [...scope, q, selected, technologyIds, sort];
  const projects = useInfiniteQuery({
    queryKey,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => getProjects({ q, technologyIds, sort, cursor: pageParam, signal }),
    getNextPageParam: (lastPage, _pages, _lastPageParam, pageParams) =>
      lastPage.nextCursor && !pageParams.includes(lastPage.nextCursor) ? lastPage.nextCursor : undefined,
    enabled: queryEnabled,
    retry: false,
    staleTime: 30_000,
  });

  const tail = useRef(null);
  const scrollIntent = useRef({ key: null, movedDown: false });
  const scrollKey = JSON.stringify(queryKey);
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = projects;
  const canAutoLoad = queryEnabled && hasNextPage && !isFetching && !projects.isError;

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
      const root = document.scrollingElement ?? document.documentElement;
      const canScroll = root.scrollHeight > root.clientHeight;
      if (nearEnd && (scrollIntent.current.movedDown || !canScroll)) {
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
    mutationFn: updateProjectReaction,
    onMutate: ({ id, reaction, active }) => {
      setReactionMotion(previous => ({
        id,
        reaction,
        name: active ? reaction + "-add" : "remove",
        sequence: (previous?.sequence ?? 0) + 1,
      }));
    },
    onError: (_error, { id, reaction }) => {
      setReactionMotion(previous => previous?.id === id && previous.reaction === reaction ? null : previous);
      const label = reaction === "like" ? "좋아요" : "북마크";
      showToast(`${label} 변경에 실패했습니다`, { tone: "error" });
    },
    onSuccess: async (data, { id, reaction, scope: mutationScope }) => {
      const changes = reaction === "like"
        ? { isLiked: data.isLiked, likeCount: data.likeCount }
        : { isBookmarked: data.isBookmarked };
      await queryClient.cancelQueries({ queryKey: mutationScope });
      queryClient.setQueriesData({ queryKey: mutationScope }, data => data && ({
        ...data,
        pages: data.pages.map(page => ({
          ...page,
          items: page.items.map(item => item.id === id ? { ...item, ...changes } : item),
        })),
      }));
      await queryClient.invalidateQueries({ queryKey: mutationScope });
    },
  });

  function updateConditions(query, technologies, { replace = false, sort: nextSort } = {}) {
    const current = new URLSearchParams(window.location.search);
    const next = new URLSearchParams(current);
    next.delete("q");
    next.delete("tech");
    if (nextSort === "createdAt_desc") next.delete("sort");
    if (nextSort === "likeCount_desc") next.set("sort", nextSort);
    const keyword = [...query.trim()].slice(0, 100).join("");
    if (keyword) next.set("q", keyword);
    technologies.forEach(name => next.append("tech", name));
    const conditions = readConditions(next);
    setConditions(previous => previous.q === conditions.q && previous.sort === conditions.sort &&
      previous.selected.join() === conditions.selected.join() ? previous : conditions);
    const search = next.toString();
    if (search === current.toString()) return;
    const href = search ? `/project?${search}` : "/project";
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
  }

  function resetFilters() {
    setRecruitmentStatus("all");
    updateConditions(q, []);
  }

  function resetConditions() {
    setRecruitmentStatus("all");
    resetSearch();
    updateConditions("", [], { sort: "createdAt_desc" });
  }

  const { mutate: submitReaction, isPending: reactionPending } = reaction;
  const bookmarkIntent = params.get(BOOKMARK_INTENT_PARAM);

  useEffect(() => {
    if (status !== "authenticated" || !bookmarkIntent || reactionPending) return;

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
      scope: ["projects", status, userId],
    });
  }, [bookmarkIntent, reactionPending, status, submitReaction, userId]);

  function requireLogin(destination) {
    if (status === "authenticated") return false;
    router.push(buildLoginHref(destination));
    return true;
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
    if (!loginPrompt) return;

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
    if (reaction.isPending || status === "checking") return;
    if (status !== "authenticated") {
      reactionTrigger.current = trigger;
      const { pathname, search } = window.location;
      setLoginPrompt({ kind, projectId: project.id, returnTo: pathname + search });
      return;
    }
    reaction.mutate({
      id: project.id,
      reaction: kind,
      active: !(kind === "like" ? project.isLiked : project.isBookmarked),
      scope,
    });
  }

  const filterError = selected.length > 0 && (catalog.isError || missingTechnology);
  const listError = queryEnabled && projects.isError && !isFetchNextPageError;
  const error = filterError || listError;
  const itemsById = new Map();
  if (queryEnabled && !error && !projects.isPlaceholderData) {
    for (const page of projects.data?.pages ?? []) {
      for (const item of page.items) {
        if (!itemsById.has(item.id)) itemsById.set(item.id, item);
      }
    }
  }
  const pendingReaction = reaction.isPending && status === "authenticated" &&
    reaction.variables.scope[2] === userId ? reaction.variables : null;
  const items = projects.data && queryEnabled && !error
    ? [...itemsById.values()].map(project => applyPendingReaction(project, pendingReaction))
    : undefined;
  const isLoading = !error && (!queryEnabled || projects.isPending || projects.isPlaceholderData);
  const skeletonCount = isLoading ? 6 : !error && projects.isFetchingNextPage ? 2 : 0;
  const isEmpty = !error && !isLoading && projects.isSuccess && items?.length === 0;
  const hasConditions = q || selected.length > 0 || recruitmentStatus !== "all" || sort !== "createdAt_desc";

  return (
    <>
      <LoginPromptDialog reaction={loginPrompt?.kind} onClose={closeLoginPrompt} onLogin={loginFromPrompt} />
      <ProjectListToolbar
        sort={sort}
        onSortChange={value => updateConditions(q, selected, { sort: value })}
        query={q}
        resetVersion={resetVersion}
        onSearch={(value, options) => {
          const current = new URLSearchParams(window.location.search);
          updateConditions(value, current.getAll("tech"), options);
        }}
        onRegister={() => { if (!requireLogin("/new-project")) router.push("/new-project"); }}
      />
      <div className={styles.results}>
        <ProjectListFilters
          options={technologyNames}
          selected={selected}
          recruitmentStatus={recruitmentStatus}
          onRecruitmentChange={setRecruitmentStatus}
          onToggle={name => updateConditions(q, selected.includes(name)
            ? selected.filter(item => item !== name)
            : [...selected, name])}
          onReset={resetFilters}
        />
        <div>
          {error && (
            <div className={styles.resultsPanel}>
              <span className={styles.resultsPanelIcon} aria-hidden="true">
                <Image src="/ic-alert-circle.svg" width={24} height={24} alt="" />
              </span>
              <div className={styles.resultsPanelMessage} role="alert">
                <h2>프로젝트를 불러오지 못했습니다</h2>
                <p>{missingTechnology
                  ? "선택한 기술 스택을 찾을 수 없습니다. 필터 설정을 확인해 주세요."
                  : "검색 조건을 유지했습니다. 네트워크 연결을 확인한 후 다시 시도하세요."}</p>
              </div>
              <button
                type="button"
                className={styles.resultsPanelButton}
                disabled={filterError ? catalog.isFetching : isFetching}
                onClick={() => void (filterError ? catalog.refetch() : projects.refetch())}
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
                  : selected.length > 0
                    ? "선택한 기술 스택에 맞는 프로젝트가 없습니다. 필터를 변경해 보세요."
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
              {items?.map(project => (
                <li key={project.id}>
                  <ProjectCard project={project} motion={reactionMotion?.id === project.id ? reactionMotion : null} onReaction={(kind, trigger) => reactToProject(project, kind, trigger)} pending={reaction.isPending || status === "checking"} />
                </li>
              ))}
              {Array.from({ length: skeletonCount }, (_, index) => (
                <ProjectCardSkeleton key={`skeleton-${index}`} />
              ))}
            </ul>
          )}
          {queryEnabled && items && hasNextPage && <div ref={tail} className={styles.listTail} aria-hidden="true" />}
          {!error && isFetchNextPageError && (
            <div className={styles.feedback} role="alert">
              <p>추가 프로젝트를 불러오지 못했습니다.</p>
              <button type="button" onClick={() => void fetchNextPage({ cancelRefetch: false })}>다시 시도</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
