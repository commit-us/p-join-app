"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export default function ProjectList() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { status, user } = useAuthSession();
  const q = [...(params.get("q") ?? "").trim()].slice(0, 100).join("");
  const selected = technologyNames.filter(name => params.getAll("tech").includes(name));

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
  const queryKey = [...scope, q, technologyIds];
  const projects = useQuery({
    queryKey,
    queryFn: ({ signal }) => getProjects({ q, technologyIds, signal }),
    enabled: status !== "checking" && (!selected.length || (catalog.isSuccess && !missingTechnology)),
    retry: false,
    staleTime: 30_000,
  });

  const reaction = useMutation({
    mutationFn: updateProjectReaction,
    onSuccess: async (data, { id, reaction, scope: mutationScope }) => {
      const changes = reaction === "like"
        ? { isLiked: data.isLiked, likeCount: data.likeCount }
        : { isBookmarked: data.isBookmarked };
      await queryClient.cancelQueries({ queryKey: mutationScope });
      queryClient.setQueriesData({ queryKey: mutationScope }, items =>
        items?.map(item => item.id === id ? { ...item, ...changes } : item),
      );
      await queryClient.invalidateQueries({ queryKey: mutationScope });
    },
  });

  function updateConditions(query, technologies) {
    const next = new URLSearchParams(params.toString());
    next.delete("q");
    next.delete("tech");
    const keyword = [...query.trim()].slice(0, 100).join("");
    if (keyword) next.set("q", keyword);
    technologies.forEach(name => next.append("tech", name));
    const search = next.toString();
    router.push(search ? `/project?${search}` : "/project");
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
  const error = filterError || projects.isError;

  return (
    <>
      <ProjectListToolbar
        key={q}
        query={q}
        onSearch={value => updateConditions(value, selected)}
        onRegister={() => { if (!requireLogin("/new-project")) router.push("/new-project"); }}
      />
      <div className={styles.results}>
        <ProjectListFilters
          options={technologyNames}
          selected={selected}
          onToggle={name => updateConditions(q, selected.includes(name)
            ? selected.filter(item => item !== name)
            : [...selected, name])}
          onReset={() => updateConditions("", [])}
        />
        <div>
          {error && (
            <div className={styles.feedback} role="alert">
              <p>{missingTechnology ? "선택한 기술 스택을 찾을 수 없습니다." : "프로젝트를 불러오지 못했습니다."}</p>
              <button type="button" onClick={() => filterError ? catalog.refetch() : projects.refetch()}>다시 시도</button>
              {filterError && <button type="button" onClick={() => updateConditions(q, [])}>기술 스택 초기화</button>}
            </div>
          )}
          {!error && projects.isPending && <p className={styles.feedback} role="status">프로젝트를 불러오는 중입니다.</p>}
          {reaction.isError && <p className={styles.feedback} role="alert">{reaction.error.message}</p>}
          {!error && projects.data?.length === 0 && (
            <div className={styles.feedback}>
              <p>검색 결과가 없습니다.</p>
              {(q || selected.length > 0) && <button type="button" onClick={() => updateConditions("", [])}>검색 조건 초기화</button>}
            </div>
          )}
          {projects.data?.length > 0 && (
            <ul className={styles.cardGrid} aria-label="프로젝트 목록">
              {projects.data.map(project => (
                <li key={project.id}>
                  <ProjectCard project={project} onReaction={kind => reactToProject(project, kind)} pending={reaction.isPending} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
