import Link from "next/link";
import ApplicationsPanel from "./ApplicationsPanel";
import BookmarkPanel from "./BookmarkPanel";
import DashboardTabs from "./DashboardTabs";
import ParticipatingPanel from "./ParticipatingPanel";
import styles from "./UserDashboard.module.css";

const listPanels = {
  participating: ParticipatingPanel,
  applications: ApplicationsPanel,
  bookmarks: BookmarkPanel,
};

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

export default function DashboardView({ tabFromUrl }) {
  const selectedTab = tabs.find(({ id }) => id === tabFromUrl) ?? tabs[0];

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>내 대시보드</h1>
      <p className={styles.description}>참여·지원·북마크한 프로젝트를 확인하세요.</p>

      <DashboardTabs tabs={tabs} selectedTabId={selectedTab.id} tabFromUrl={tabFromUrl} />

      {tabs.map(({ id, emptyTitle }) => {
        const emptyState = (
          <div className={styles.emptyState}>
            <span aria-hidden="true" className={styles.emptyIcon}>
              <span className={styles.icon} data-icon={id} />
            </span>
            <h2>{emptyTitle}</h2>
            <Link className={styles.primaryButton} href="/project" prefetch={false}>
              프로젝트 둘러보기
            </Link>
          </div>
        );
        const isSelected = id === selectedTab.id;
        const ListPanel = listPanels[id];

        return (
          <section
            aria-labelledby={`dashboard-tab-${id}`}
            className={styles.projectGrid}
            hidden={!isSelected}
            id={`dashboard-panel-${id}`}
            key={id}
            role="tabpanel"
            tabIndex={0}
          >
            {isSelected && (ListPanel ? <ListPanel>{emptyState}</ListPanel> : emptyState)}
          </section>
        );
      })}
    </main>
  );
}
