"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { notifyProjectListReentry } from "../lib/navigation/project-list-navigation";
import styles from "./authenticated-header.module.css";

function profileInitial(nickname = "") {
  return [...nickname.trim()][0] ?? "P";
}

function isPathActive(pathname, prefix) {
  return pathname === prefix || Boolean(pathname?.startsWith(`${prefix}/`));
}

export default function AuthenticatedHeader({ avatarUrl = null, nickname = "" }) {
  const pathname = usePathname();
  const exploreActive = isPathActive(pathname, "/project");
  const myProjectsActive = isPathActive(pathname, "/admin/project");
  const accountActive = pathname === "/account";

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link className={styles.logo} href="/" aria-label="P Join 홈">
          <Image src="/pjoin-logo.png" width={120} height={40} alt="P Join" priority />
        </Link>
        <nav className={styles.navigation} aria-label="주요 메뉴">
          <Link
            className={exploreActive ? styles.active : undefined}
            href="/project"
            onNavigate={notifyProjectListReentry}
            aria-current={exploreActive ? "page" : undefined}
          >
            프로젝트 탐색
          </Link>
          <Link
            className={myProjectsActive ? styles.active : undefined}
            href="/admin/project"
            aria-current={myProjectsActive ? "page" : undefined}
          >
            내 프로젝트
          </Link>
          <span className={styles.notification} aria-label="읽지 않은 알림 0개">
            <Image src="/notification-bell.svg" width={24} height={24} alt="" />
          </span>
          <Link
            className={styles.headerAvatar}
            href="/account"
            aria-label="내 프로필"
            aria-current={accountActive ? "page" : undefined}
          >
            {avatarUrl
              ? <Image src={avatarUrl} width={40} height={40} unoptimized alt="" />
              : profileInitial(nickname)}
          </Link>
        </nav>
      </div>
    </header>
  );
}
