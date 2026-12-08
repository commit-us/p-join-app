"use client";

import { usePathname } from "next/navigation";
import { isAuthEntryPath } from "../lib/auth/navigation";
import AuthenticatedHeader from "./authenticated-header";
import { useAuthSession } from "./auth-session";
import PublicHeader from "./public-header";

export default function AppHeader() {
  const pathname = usePathname();
  const { status, user } = useAuthSession();

  if (status === "authenticated") {
    return <AuthenticatedHeader avatarUrl={user?.avatarUrl ?? null} nickname={user?.nickname ?? ""} />;
  }

  return <PublicHeader showLogin={status === "unauthenticated" && !isAuthEntryPath(pathname)} />;
}
