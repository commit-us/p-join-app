"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import CancelApplicationDialog from "./CancelApplicationDialog";
import { getRecruitmentLabel } from "./RecruitmentLabel";
import styles from "./UserDashboard.module.css";

const tabs = [
  {
    id: "participating",
    label: "참여 중",
    emptyTitle: "참여 중인 프로젝트가 없습니다",
  },
  {
    id: "applications",
    label: "지원한 프로젝트",
    emptyTitle: "지원한 프로젝트가 없습니다",
  },
  {
    id: "bookmarks",
    label: "북마크",
    emptyTitle: "북마크한 프로젝트가 없습니다",
  },
];

const statusLabels = {
  participating: { text: "참여 중", icon: "/ic-dashboard-participating.svg" },
  approved: { text: "승인", icon: "/ic-dashboard-approved.svg" },
  pending: { text: "대기", icon: "/ic-dashboard-pending.svg" },
  rejected: { text: "거절", icon: "/ic-dashboard-rejected.svg" },
  cancelled: { text: "취소", icon: "/ic-dashboard-cancelled.svg" },
  bookmarked: { text: "북마크", icon: "/ic-bookmark-outline.svg" },
};

function ProjectCard({ project, today, onCancel }) {
  const { id, title, description, status } = project;
  const [isBookmarked, setIsBookmarked] = useState(status === "bookmarked");
  const detailPath = `/project/${id}`;
  const opensMyProject = status === "participating";
  const cardHref = opensMyProject
    ? `/admin/project?projectId=${encodeURIComponent(id)}`
    : detailPath;
  const statusLabel = statusLabels[status];

  return (
    <article className={styles.card}>
      <div className={styles.cardContent}>
        <h2>
          <Link className={styles.cardLink} href={cardHref} prefetch={false}>{title}</Link>
        </h2>
        <p className={styles.cardDescription}>{description}</p>
        <p className={styles.recruitmentStatus}>{getRecruitmentLabel(project, today)}</p>
      </div>
      <div className={styles.cardFooter}>
        {statusLabel && (status !== "bookmarked" || isBookmarked) && (
          <span className={styles.cardStatus}>
            <Image src={statusLabel.icon} alt="" width={16} height={16} />
            {statusLabel.text}
          </span>
        )}
        {status === "pending" && (
          <button className={`${styles.secondaryButton} ${styles.cardAction}`} type="button" onClick={() => onCancel(project)}>
            지원 취소
          </button>
        )}
        {status === "bookmarked" && (
          <button
            className={`${styles.secondaryButton} ${styles.cardAction}`}
            type="button"
            onClick={() => setIsBookmarked((bookmarked) => !bookmarked)}
          >
            {isBookmarked ? "북마크 해제" : "북마크 등록"}
          </button>
        )}
        {status !== "pending" && status !== "bookmarked" && (
          <Link
            className={`${styles.secondaryButton} ${styles.cardAction}`}
            href={cardHref}
            prefetch={false}
            tabIndex={-1}
          >
            {opensMyProject ? "프로젝트 열기" : "상세 보기"}
          </Link>
        )}
      </div>
    </article>
  );
}

export default function DashboardView({ projects = [], today }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab");
  const selectedTab = tabs.find(({ id }) => id === tabFromUrl) ?? tabs[0];
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [cancelledProjectIds, setCancelledProjectIds] = useState([]);

  function cancelApplication() {
    setCancelledProjectIds((ids) => [...ids, selectedApplication.id]);
  }

  const selectTab = useCallback((id) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", id);

    const query = params.toString();
    const href = `${pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    router.replace(href, { scroll: false });
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (tabFromUrl !== selectedTab.id) selectTab(selectedTab.id);
  }, [selectTab, selectedTab.id, tabFromUrl]);

  function handleTabKeys(event) {
    const buttons = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
    const focusedIndex = buttons.indexOf(event.target);
    if (focusedIndex === -1) return;

    let nextIndex;

    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (focusedIndex - 1 + tabs.length) % tabs.length;
        break;
      case "ArrowRight":
        nextIndex = (focusedIndex + 1) % tabs.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    selectTab(tabs[nextIndex].id);
    buttons[nextIndex].focus();
  }

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>내 대시보드</h1>
      <p className={styles.description}>참여·지원·북마크한 프로젝트를 확인하세요.</p>

      <div
        className={styles.tabs}
        role="tablist"
        aria-label="프로젝트 분류"
        onKeyDown={handleTabKeys}
      >
        {tabs.map(({ id, label }) => (
          <button
            aria-controls={`dashboard-panel-${id}`}
            aria-selected={id === selectedTab.id}
            className={styles.tab}
            id={`dashboard-tab-${id}`}
            key={id}
            onClick={() => selectTab(id)}
            role="tab"
            tabIndex={id === selectedTab.id ? 0 : -1}
            type="button"
          >
            <span aria-hidden="true" className={styles.icon} data-icon={id} />
            {label}
          </button>
        ))}
      </div>

      {tabs.map(({ id, emptyTitle }) => {
        const tabProjects = projects.filter((project) => project.tab === id);

        return (
          <section
            aria-labelledby={`dashboard-tab-${id}`}
            className={styles.projectGrid}
            hidden={id !== selectedTab.id}
            id={`dashboard-panel-${id}`}
            key={id}
            role="tabpanel"
            tabIndex={0}
          >
            {tabProjects.length > 0 ? tabProjects.map((project) => (
              <ProjectCard
                key={project.id}
                today={today}
                project={cancelledProjectIds.includes(project.id) ? { ...project, status: "cancelled" } : project}
                onCancel={setSelectedApplication}
              />
            )) : (
              <div className={styles.emptyState}>
                <span aria-hidden="true" className={styles.emptyIcon}>
                  <span className={styles.icon} data-icon={id} />
                </span>
                <h2>{emptyTitle}</h2>
                <Link className={styles.primaryButton} href="/project" prefetch={false}>
                  프로젝트 둘러보기
                </Link>
              </div>
            )}
          </section>
        );
      })}
      <CancelApplicationDialog
        project={selectedApplication}
        onClose={() => setSelectedApplication(null)}
        onConfirm={cancelApplication}
      />
    </main>
  );
}
