"use client";

import Image from "next/image";
import { avatarImageSrc } from "../lib/profile/avatar-url.js";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MY_PROJECTS_PATH } from "../features/project-management/project-api";
import { notifyProjectListReentry } from "../lib/navigation/project-list-navigation";
import { NotificationBell } from "../features/notifications/Notifications";
import styles from "./authenticated-header.module.css";

const DASHBOARD_PATH = "/dashboard";

function profileInitial(nickname = "") {
  return [...nickname.trim()][0] ?? "P";
}

function isPathActive(pathname, prefix) {
  return pathname === prefix || Boolean(pathname?.startsWith(`${prefix}/`));
}

export default function AuthenticatedHeader({ avatarUrl = null, nickname = "", notificationUserId, loggingOut, onLogout }) {
  const pathname = usePathname();
  const exploreActive = isPathActive(pathname, "/project");
  const dashboardActive = pathname === DASHBOARD_PATH;
  const myProjectsActive = isPathActive(pathname, MY_PROJECTS_PATH);
  const accountActive = pathname === "/account";

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link className={styles.logo} href="/project" onNavigate={notifyProjectListReentry} aria-label="P Join 홈">
          <Image src="/pjoin-logo.png" width={120} height={40} alt="P Join" priority />
        </Link>
        <nav className={styles.navigation} aria-label="주요 메뉴">
          <Link
            className={`${styles.menuLink} ${exploreActive ? styles.active : ""}`}
            href="/project"
            onNavigate={notifyProjectListReentry}
            aria-current={exploreActive ? "page" : undefined}
          >
            프로젝트 탐색
          </Link>
          <Link
            className={`${styles.menuLink} ${dashboardActive ? styles.active : ""}`}
            href={DASHBOARD_PATH}
            aria-current={dashboardActive ? "page" : undefined}
          >
            대시보드
          </Link>
          <Link
            className={`${styles.menuLink} ${myProjectsActive ? styles.active : ""}`}
            href={MY_PROJECTS_PATH}
            aria-current={myProjectsActive ? "page" : undefined}
          >
            내 프로젝트
          </Link>
          {notificationUserId && <NotificationBell key={notificationUserId} userId={notificationUserId} className={styles.notification} />}
          <Link
            className={styles.headerAvatar}
            href="/account"
            aria-label="내 프로필"
            aria-current={accountActive ? "page" : undefined}
          >
            <span className={styles.avatarContent} aria-hidden="true">
              {avatarUrl
                ? <Image src={avatarImageSrc(avatarUrl)} width={40} height={40} unoptimized alt="" />
                : profileInitial(nickname)}
            </span>
          </Link>
          <button
            className={styles.logout}
            type="button"
            aria-label="로그아웃"
            disabled={loggingOut}
            onClick={onLogout}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17v3H4V4h6v3m5 1 4 4-4 4m4-4H8" />
            </svg>
          </button>
        </nav>
      </div>
    </header>
  );
}
