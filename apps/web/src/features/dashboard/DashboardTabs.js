"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import styles from "./UserDashboard.module.css";

export default function DashboardTabs({ tabs, selectedTabId, tabFromUrl }) {
  const pathname = usePathname();
  const router = useRouter();
  const tabListRef = useRef(null);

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

  useLayoutEffect(() => {
    const tabList = tabListRef.current;
    const buttons = tabList.querySelectorAll('[role="tab"]');
    const selectedButton = tabList.querySelector('[aria-selected="true"]');

    function updateIndicator() {
      const { left, width } = selectedButton.getBoundingClientRect();
      const listLeft = tabList.getBoundingClientRect().left;

      tabList.style.setProperty("--tab-indicator-offset", `${left - listLeft}px`);
      tabList.style.setProperty("--tab-indicator-width", `${width}px`);
      tabList.dataset.tabIndicator = "";
    }

    updateIndicator();

    const observer = new ResizeObserver(updateIndicator);
    observer.observe(tabList);
    buttons.forEach(button => observer.observe(button));

    return () => observer.disconnect();
  }, [selectedTabId]);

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
      ref={tabListRef}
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
          {id === "bookmarks" ? (
            <svg aria-hidden="true" className={styles.bookmarkTabIcon} viewBox="0 0 24 24">
              <path
                d="M6.5 5.75C6.5 5.28587 6.68437 4.84075 7.01256 4.51256C7.34075 4.18437 7.78587 4 8.25 4H15.75C16.2141 4 16.6592 4.18437 16.9874 4.51256C17.3156 4.84075 17.5 5.28587 17.5 5.75V19.85L12 16.2L6.5 19.85V5.75Z"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <span aria-hidden="true" className={styles.icon} data-icon={id} />
          )}
          {label}
        </button>
      ))}
    </div>
  );
}
