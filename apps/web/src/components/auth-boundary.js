"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { AUTH_EXPIRED_EVENT, buildLoginHref, isAuthEntryPath } from "../lib/auth/navigation";

export default function AuthBoundary({ children }) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    function handleSessionExpired() {
      if (isAuthEntryPath(pathname)) return;
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      router.replace(buildLoginHref(returnTo, { expired: true }));
    }

    window.addEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleSessionExpired);
  }, [pathname, router]);

  return children;
}
