"use client";

import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import { meApplicationsQueryKey } from "../../lib/api/project-list-query-keys";
import { projectMyStateQueryKey } from "../../lib/api/projects";
import { AUTH_SESSION_QUERY_KEY } from "../../lib/auth/queries";
import { cancelProjectApplication, getMyApplications } from "../applications/api";
import ProjectDescriptionExcerpt from "../projects/ProjectDescriptionExcerpt";
import CancelApplicationDialog from "./CancelApplicationDialog";
import DashboardCardStatus from "./DashboardCardStatus";
import DashboardProjectList, { DASHBOARD_PAGE_SIZE, dashboardListQueryOptions } from "./DashboardProjectList";
import { getKoreaDate, getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

function ApplicationCard({ application, today, onCancel }) {
  const [cancelOpen, setCancelOpen] = useState(false);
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
        <ProjectDescriptionExcerpt className={styles.cardDescription}>{application.description}</ProjectDescriptionExcerpt>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(application, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        <DashboardCardStatus status={application.status} />
        {isPending ? (
          <button
            type="button"
            className={`${styles.secondaryButton} ${styles.cardAction}`}
            aria-haspopup="dialog"
            onClick={() => setCancelOpen(true)}
          >
            지원 취소
          </button>
        ) : (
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
      {cancelOpen && (
        <CancelApplicationDialog
          project={application}
          onClose={() => setCancelOpen(false)}
          onConfirm={() => onCancel(application)}
        />
      )}
    </article>
  );
}

export default function ApplicationsPanel({ children }) {
  const { status, user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const queryClient = useQueryClient();
  const queryKey = meApplicationsQueryKey(userId);
  const query = useInfiniteQuery({
    ...dashboardListQueryOptions,
    queryKey,
    enabled: status === "authenticated" && Boolean(userId),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => getMyApplications({ page: pageParam, size: DASHBOARD_PAGE_SIZE, signal }),
    getNextPageParam: ({ page, size, total, items }) =>
      items.length > 0 && page * size < total ? page + 1 : undefined,
  });
  const applications = query.data?.pages.flatMap(page => page.items) ?? [];
  const today = getKoreaDate();

  async function handleCancel(application) {
    const sessionUser = queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
    if (application.status !== "pending" || !userId || (sessionUser?.userId ?? sessionUser?.id) !== userId) {
      throw new Error("취소할 수 있는 지원 내역이 없습니다.");
    }
    const stateKey = projectMyStateQueryKey(userId, application.projectId);
    const listFilter = { queryKey, exact: true };
    const stateFilter = { queryKey: stateKey, exact: true };
    const isCurrentSession = () => queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user === sessionUser;

    let result;
    try {
      result = await cancelProjectApplication(application.projectId, application.id);
    } catch (error) {
      if (isCurrentSession() && ["APPLICATION_ALREADY_HANDLED", "INVALID_RESPONSE"].includes(error.code)) {
        void queryClient.invalidateQueries(listFilter);
        void queryClient.invalidateQueries(stateFilter);
      }
      throw error;
    }

    if (!isCurrentSession()) return;
    await Promise.all([queryClient.cancelQueries(listFilter), queryClient.cancelQueries(stateFilter)]);
    if (!isCurrentSession()) return;
    queryClient.setQueryData(queryKey, current => current && ({
      ...current,
      pages: current.pages.map(page => ({
        ...page,
        items: page.items.map(item => item.id === result.id ? { ...item, status: result.status } : item),
      })),
    }));
    queryClient.setQueryData(stateKey, current => current?.myApplication?.applicationId === result.id ? {
      ...current,
      myApplication: { ...current.myApplication, status: result.status },
    } : current);
    void queryClient.invalidateQueries(listFilter);
    void queryClient.invalidateQueries(stateFilter);
  }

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
        <ApplicationCard key={application.id} application={application} today={today} onCancel={handleCancel} />
      )) : children}
    </DashboardProjectList>
  );
}
