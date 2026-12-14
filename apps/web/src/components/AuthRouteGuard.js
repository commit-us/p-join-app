"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { buildLoginHref } from "../lib/auth/navigation";
import { useAuthSession } from "./auth-session";
import { PAGE_ERROR_KIND } from "../lib/api/page-error";
import PageErrorState from "./page-error-state";

export default function AuthRouteGuard({ children }) {
  const pathname = usePathname();
  return <ProtectedScreen key={pathname} pathname={pathname}>{children}</ProtectedScreen>;
}

function ProtectedScreen({ pathname, children }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { expired, retry, signedOut, status } = useAuthSession();
  const [isCheckingOnEntry, setCheckingOnEntry] = useState(true);

  useEffect(() => {
    let active = true;
    void retry({ cancelRefetch: false }).then(() => {
      if (active) setCheckingOnEntry(false);
    });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (isCheckingOnEntry || status !== "unauthenticated") return;
    if (signedOut) {
      router.replace("/project");
      return;
    }
    const query = searchParams.toString();
    const hash = window.location.hash;
    const returnTo = `${query ? `${pathname}?${query}` : pathname}${hash}`;
    router.replace(buildLoginHref(returnTo, { expired }));
  }, [expired, isCheckingOnEntry, pathname, router, searchParams, signedOut, status]);

  if (isCheckingOnEntry) return <main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>;
  if (status === "authenticated") return children;
  if (status === "unavailable") {
    return (
      <PageErrorState
        kind={PAGE_ERROR_KIND.TEMPORARY}
        status="503"
        title="일시적으로 세션을 확인할 수 없습니다"
        description="로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요."
        onRetry={retry}
      />
    );
  }
  return <main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>;
}
