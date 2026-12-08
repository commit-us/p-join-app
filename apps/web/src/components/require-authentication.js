"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { buildLoginHref } from "../lib/auth/navigation";
import { useAuthSession } from "./auth-session";

export default function RequireAuthentication({ children }) {
  const router = useRouter();
  const { expired, retry, status } = useAuthSession();

  useEffect(() => {
    if (status === "unauthenticated") {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      router.replace(buildLoginHref(returnTo, { expired }));
    }
  }, [expired, router, status]);

  if (status === "authenticated") return children;
  if (status === "unavailable") {
    return (
      <main className="page" role="alert">
        <h1>일시적으로 세션을 확인할 수 없습니다.</h1>
        <p className="description">잠시 후 다시 시도해 주세요.</p>
        <button type="button" onClick={() => void retry()}>다시 시도</button>
      </main>
    );
  }
  return <main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>;
}
