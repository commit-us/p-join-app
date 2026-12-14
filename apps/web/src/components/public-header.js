"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { notifyProjectListReentry } from "../lib/navigation/project-list-navigation";
import styles from "./public-header.module.css";

export default function PublicHeader({ authEntry = false, showNavigation = true, showLogin = false }) {
  const pathname = usePathname();
  const exploreActive = pathname === "/project" || pathname?.startsWith("/project/");
  return (
    <header className={styles.header} data-auth-entry={authEntry || undefined}>
      <div className={styles.inner}>
        <Link className={styles.logoLink} href="/project" onNavigate={notifyProjectListReentry} aria-label="P Join 홈">
          <Image src="/pjoin-logo.png" width={120} height={40} alt="P Join" priority />
        </Link>
        {showNavigation && (
          <nav className={styles.navigation} aria-label="주요 메뉴">
            <Link className={styles.headerLink} href="/project" onNavigate={notifyProjectListReentry} aria-current={exploreActive ? "page" : undefined}>
              프로젝트 탐색
            </Link>
            {showLogin && <Link className={styles.headerLink} href="/login" aria-current={pathname === "/login" ? "page" : undefined}>로그인</Link>}
            {authEntry && !showLogin && <span className={`${styles.headerLink} ${styles.loginPlaceholder}`} aria-hidden="true">로그인</span>}
          </nav>
        )}
      </div>
    </header>
  );
}
