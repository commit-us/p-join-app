"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { initializeInternalHistory, recordInternalPath } from "../lib/navigation/internal-history";

function hasSameOriginReferrer() {
  if (!document.referrer) return false;
  try {
    return new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

export default function InternalNavigationTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialized = useRef(false);
  const search = searchParams.toString();

  useEffect(() => {
    const path = `${pathname}${search ? `?${search}` : ""}${window.location.hash}`;
    if (!initialized.current) {
      initializeInternalHistory(window.sessionStorage, path, {
        continueSession: hasSameOriginReferrer(),
      });
      initialized.current = true;
      return;
    }
    recordInternalPath(window.sessionStorage, path);
  }, [pathname, search]);

  return null;
}
