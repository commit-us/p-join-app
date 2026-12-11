"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import styles from "./UserDashboard.module.css";

export default function DashboardTabs({ tabs, selectedTabId, tabFromUrl }) {
  const pathname = usePathname();
  const router = useRouter();

  const selectTab = useCallback((id) => {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", id);

    const query = params.toString();
    const href = `${pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    router.replace(href, { scroll: false });
  }, [pathname, router]);

  useEffect(() => {
    if (tabFromUrl !== selectedTabId) selectTab(selectedTabId);
  }, [selectTab, selectedTabId, tabFromUrl]);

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
    <div
      className={styles.tabs}
      role="tablist"
      aria-label="프로젝트 분류"
      onKeyDown={handleTabKeys}
    >
      {tabs.map(({ id, label }) => (
        <button
          aria-controls={`dashboard-panel-${id}`}
          aria-selected={id === selectedTabId}
          className={styles.tab}
          id={`dashboard-tab-${id}`}
          key={id}
          onClick={() => selectTab(id)}
          role="tab"
          tabIndex={id === selectedTabId ? 0 : -1}
          type="button"
        >
          <span aria-hidden="true" className={styles.icon} data-icon={id} />
          {label}
        </button>
      ))}
    </div>
  );
}
