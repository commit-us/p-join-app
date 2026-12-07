"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getProfile } from "../lib/auth/client";
import styles from "./authenticated-header.module.css";

function profileInitial(nickname = "") {
  return [...nickname.trim()][0] ?? "P";
}

function isPathActive(pathname, prefix) {
  return pathname === prefix || Boolean(pathname?.startsWith(`${prefix}/`));
}

export default function AuthenticatedHeader({ avatarUrl, nickname }) {
  const pathname = usePathname();
  const [loadedProfile, setLoadedProfile] = useState(null);
  const needsProfile = avatarUrl === undefined || nickname === undefined;

  useEffect(() => {
    if (!needsProfile) return undefined;
    let active = true;
    getProfile()
      .then((payload) => {
        if (active && payload?.data) {
          setLoadedProfile({
            avatarUrl: payload.data.avatarUrl ?? null,
            nickname: payload.data.nickname ?? "",
          });
        }
      })
      .catch(() => {
        // Header falls back to the default initial when profile loading is unavailable.
      });
    return () => { active = false; };
  }, [needsProfile]);

  const resolvedAvatarUrl = avatarUrl !== undefined ? avatarUrl : loadedProfile?.avatarUrl ?? null;
  const resolvedNickname = nickname !== undefined ? nickname : loadedProfile?.nickname ?? "";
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
            {resolvedAvatarUrl
              ? <Image src={resolvedAvatarUrl} width={40} height={40} unoptimized alt="" />
              : profileInitial(resolvedNickname)}
          </Link>
        </nav>
      </div>
    </header>
  );
}
