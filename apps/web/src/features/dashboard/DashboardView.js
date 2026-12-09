"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect } from "react";
import BookmarkPanel from "./BookmarkPanel";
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

export default function DashboardView() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab");
  const selectedTab = tabs.find(({ id }) => id === tabFromUrl) ?? tabs[0];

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
            {id === "bookmarks" ? isSelected && <BookmarkPanel>{emptyState}</BookmarkPanel> : emptyState}
          </section>
        );
      })}
    </main>
  );
}
