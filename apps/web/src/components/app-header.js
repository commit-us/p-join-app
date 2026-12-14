"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { logout } from "../lib/auth/client";
import { requestDiscardNavigation } from "../lib/use-discard-navigation";
import { isAuthEntryPath } from "../lib/auth/navigation";
import AuthenticatedHeader from "./authenticated-header";
import { useAuthSession } from "./auth-session";
import PublicHeader from "./public-header";
import { useToast } from "./toast/ToastProvider";

export default function AppHeader() {
  const pathname = usePathname();
  const showToast = useToast();
  const { setUnauthenticated, status, user } = useAuthSession();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      await setUnauthenticated({ signedOut: true });
    } catch {
      showToast("로그아웃하지 못했습니다. 다시 시도해 주세요.", { tone: "error" });
    } finally {
      setLoggingOut(false);
    }
  }

  if (status === "authenticated") {
    return (
      <AuthenticatedHeader
        avatarUrl={user?.avatarUrl ?? null}
        nickname={user?.nickname ?? ""}
        notificationUserId={user?.userId ?? user?.id}
        loggingOut={loggingOut}
        onLogout={() => requestDiscardNavigation(handleLogout)}
      />
    );
  }

  const authEntry = isAuthEntryPath(pathname);
  return <PublicHeader authEntry={authEntry} showNavigation={status !== "checking"} showLogin={!authEntry} />;
}
