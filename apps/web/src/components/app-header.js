"use client";

import { usePathname, useRouter } from "next/navigation";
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
  const router = useRouter();
  const showToast = useToast();
  const { setUnauthenticated, status, user } = useAuthSession();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      await setUnauthenticated({ signedOut: true });
      router.replace("/");
      router.refresh();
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
        loggingOut={loggingOut}
        onLogout={() => requestDiscardNavigation(handleLogout)}
      />
    );
  }

  return <PublicHeader showNavigation={status !== "checking"} showLogin={!isAuthEntryPath(pathname)} />;
}
