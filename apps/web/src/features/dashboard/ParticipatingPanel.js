"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useAuthSession } from "../../components/auth-session";
import { ApiClientError, apiRequest } from "../../lib/api/client";
import { meParticipatingProjectsQueryKey } from "../../lib/api/project-list-query-keys";
import ProjectDescriptionExcerpt from "../projects/ProjectDescriptionExcerpt";
import DashboardCardStatus from "./DashboardCardStatus";
import DashboardProjectList, { DASHBOARD_PAGE_SIZE, dashboardListQueryOptions, getDashboardNextCursor } from "./DashboardProjectList";
import { getKoreaDate, getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

async function getParticipatingProjects({ pageParam, signal }) {
  const params = new URLSearchParams({ limit: String(DASHBOARD_PAGE_SIZE) });
  if (pageParam) params.set("cursor", pageParam);

  const payload = await apiRequest(`/api/me/projects?${params}`, { signal, cache: "no-store" });
  const { items, nextCursor } = payload?.data ?? {};
  if (!Array.isArray(items) || (nextCursor !== null && typeof nextCursor !== "string")) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "참여 중인 프로젝트 목록 응답 형식이 올바르지 않습니다.");
  }
  return { items, nextCursor };
}

function ParticipatingCard({ project, today }) {
  return (
    <article className={styles.card}>
      <div className={styles.cardContent}>
        <h2 className={styles.cardDescription}>{project.title}</h2>
        <ProjectDescriptionExcerpt className={styles.cardDescription}>{project.description}</ProjectDescriptionExcerpt>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(project, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        <DashboardCardStatus status="participating" />
        <Link
          className={`${styles.cardLink} ${styles.secondaryButton}`}
          href={`/admin/project?projectId=${encodeURIComponent(project.projectId)}`}
          aria-label={`${project.title} 프로젝트 열기`}
          prefetch={false}
        >
          프로젝트 열기
        </Link>
      </div>
    </article>
  );
}

export default function ParticipatingPanel({ children }) {
  const { status, user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const query = useInfiniteQuery({
    ...dashboardListQueryOptions,
    queryKey: meParticipatingProjectsQueryKey(userId),
    enabled: status === "authenticated" && Boolean(userId),
    queryFn: getParticipatingProjects,
    getNextPageParam: (lastPage, _pages, _lastPageParam, pageParams) =>
      getDashboardNextCursor(lastPage.nextCursor, pageParams),
  });
  const projects = query.data?.pages.flatMap(page => page.items) ?? [];
  const today = getKoreaDate();

  return (
    <DashboardProjectList
      key={userId}
      query={query}
      tab="participating"
      loadingMessage="참여 중인 프로젝트를 불러오는 중입니다."
      nextLoadingMessage="다음 참여 프로젝트를 불러오는 중입니다."
      nextErrorMessage="다음 참여 프로젝트를 불러오지 못했습니다"
      hasItems={projects.length > 0}
    >
      {projects.length > 0 ? projects.map(project => (
        <ParticipatingCard key={project.projectId} project={project} today={today} />
      )) : children}
    </DashboardProjectList>
  );
}
