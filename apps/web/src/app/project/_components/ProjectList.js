"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthSession } from "../../../components/auth-session";
import { getProjectTechnologies, getProjects, updateProjectReaction } from "../../../lib/api/projects";
import { buildLoginHref } from "../../../lib/auth/navigation";
import styles from "../ProjectList.module.css";
import ProjectCard from "./ProjectCard";
import { ProjectListFilters } from "./ProjectListFilters";
import { ProjectListToolbar } from "./ProjectListToolbar";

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

export default function ProjectList() {
  const router = useRouter();
  const [resetVersion, resetSearch] = useReducer(value => value + 1, 0);
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { status, user } = useAuthSession();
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
  const scope = ["projects", status, user?.userId ?? user?.id ?? null];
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

  function resetConditions() {
    resetSearch();
    updateConditions("", [], { sort: "createdAt_desc" });
  }

  function requireLogin(destination) {
    if (status === "authenticated") return false;
    router.push(buildLoginHref(destination));
    return true;
  }

  function reactToProject(project, kind) {
    const currentUrl = `/project${params.size ? `?${params}` : ""}`;
    if (reaction.isPending || requireLogin(currentUrl)) return;
    reaction.mutate({
      id: project.id,
      reaction: kind,
      active: !(kind === "like" ? project.isLiked : project.isBookmarked),
      scope,
    });
  }

  const filterError = selected.length > 0 && (catalog.isError || missingTechnology);
  const error = filterError || (queryEnabled && projects.isError && !projects.data);
  const itemsById = new Map();
  if (queryEnabled && !error && !projects.isPlaceholderData) {
    for (const page of projects.data?.pages ?? []) {
      for (const item of page.items) {
        if (!itemsById.has(item.id)) itemsById.set(item.id, item);
      }
    }
  }
  const items = projects.data && queryEnabled && !error ? [...itemsById.values()] : undefined;
  const isLoading = !error && (!queryEnabled || projects.isPending || projects.isPlaceholderData);

  return (
    <>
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
          onToggle={name => updateConditions(q, selected.includes(name)
            ? selected.filter(item => item !== name)
            : [...selected, name])}
          onReset={resetConditions}
        />
        <div>
          {error && (
            <div className={styles.feedback} role="alert">
              <p>{missingTechnology ? "선택한 기술 스택을 찾을 수 없습니다." : "프로젝트를 불러오지 못했습니다."}</p>
              <button type="button" onClick={() => filterError ? catalog.refetch() : projects.refetch()}>다시 시도</button>
              {filterError && <button type="button" onClick={() => updateConditions(q, [])}>기술 스택 초기화</button>}
            </div>
          )}
          {isLoading && <p className={styles.feedback} role="status">프로젝트를 불러오는 중입니다.</p>}
          {reaction.isError && <p className={styles.feedback} role="alert">{reaction.error.message}</p>}
          {items?.length === 0 && (
            <div className={styles.feedback}>
              <p>검색 결과가 없습니다.</p>
              {(q || selected.length > 0 || sort !== "createdAt_desc") && <button type="button" onClick={resetConditions}>검색 조건 초기화</button>}
            </div>
          )}
          {items?.length > 0 && (
            <ul className={styles.cardGrid} aria-label="프로젝트 목록">
              {items.map(project => (
                <li key={project.id}>
                  <ProjectCard project={project} onReaction={kind => reactToProject(project, kind)} pending={reaction.isPending} />
                </li>
              ))}
            </ul>
          )}
          {queryEnabled && items && hasNextPage && <div ref={tail} className={styles.listTail} aria-hidden="true" />}
          {projects.isFetchingNextPage && (
            <p className={styles.feedback} role="status">프로젝트를 더 불러오는 중입니다.</p>
          )}
          {isFetchNextPageError && (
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
