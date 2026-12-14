"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useAuthSession } from "../../components/auth-session";
import { meApplicationsQueryKey } from "../../lib/api/project-list-query-keys";
import { getMyApplications } from "../applications/api";
import DashboardCardStatus from "./DashboardCardStatus";
import DashboardProjectList, { DASHBOARD_PAGE_SIZE, dashboardListQueryOptions } from "./DashboardProjectList";
import { getKoreaDate, getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

function ApplicationCard({ application, today }) {
  const href = `/project/${encodeURIComponent(application.projectId)}`;
  const isPending = application.status === "pending";

  return (
    <article className={styles.card}>
      <div className={styles.cardContent}>
        <h2 className={styles.cardDescription}>
          {isPending ? (
            <Link className={styles.cardLink} href={href} prefetch={false}>{application.title}</Link>
          ) : application.title}
        </h2>
        <p className={styles.cardDescription}>{application.description}</p>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(application, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        <DashboardCardStatus status={application.status} />
        {!isPending && (
          <Link
            className={`${styles.cardLink} ${styles.secondaryButton}`}
            href={href}
            aria-label={`${application.title} 상세 보기`}
            prefetch={false}
          >
            상세 보기
          </Link>
        )}
      </div>
    </article>
  );
}

export default function ApplicationsPanel({ children }) {
  const { status, user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const query = useInfiniteQuery({
    ...dashboardListQueryOptions,
    queryKey: meApplicationsQueryKey(userId),
    enabled: status === "authenticated" && Boolean(userId),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => getMyApplications({ page: pageParam, size: DASHBOARD_PAGE_SIZE, signal }),
    getNextPageParam: ({ page, size, total, items }) =>
      items.length > 0 && page * size < total ? page + 1 : undefined,
  });
  const applications = query.data?.pages.flatMap(page => page.items) ?? [];
  const today = getKoreaDate();

  return (
    <DashboardProjectList
      key={userId}
      query={query}
      tab="applications"
      loadingMessage="지원한 프로젝트를 불러오는 중입니다."
      nextLoadingMessage="다음 지원 내역을 불러오는 중입니다."
      nextErrorMessage="다음 지원 내역을 불러오지 못했습니다"
      hasItems={applications.length > 0}
    >
      {applications.length > 0 ? applications.map(application => (
        <ApplicationCard key={application.id} application={application} today={today} />
      )) : children}
    </DashboardProjectList>
  );
}
