"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiClientError } from "../lib/api/client";
import { getCurrentUser } from "../lib/auth/client";
import { buildLoginHref } from "../lib/auth/navigation";
import { markAuthenticated, wasAuthenticated } from "../lib/auth/session-state";

async function inspectSession() {
  try {
    await getCurrentUser({ notifyOnUnauthenticated: false });
    markAuthenticated();
    return { status: "authenticated" };
  } catch (error) {
    if (error instanceof ApiClientError && error.code === "UNAUTHENTICATED") {
      return { status: "unauthenticated", expired: wasAuthenticated() };
    }
    return { status: "unavailable" };
  }
}

export default function RequireAuthentication({ children }) {
  const router = useRouter();
  const [status, setStatus] = useState("checking");

  const applyResult = useCallback((result) => {
    if (result.status === "unauthenticated") {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      router.replace(buildLoginHref(returnTo, { expired: result.expired }));
    } else {
      setStatus(result.status);
    }
  }, [router]);

  const checkSession = useCallback(async () => {
    applyResult(await inspectSession());
  }, [applyResult]);

  useEffect(() => {
    let active = true;
    inspectSession().then((result) => {
      if (active) applyResult(result);
    });
    return () => { active = false; };
  }, [applyResult]);

  if (status === "authenticated") return children;
  if (status === "unavailable") {
    const retry = () => {
      setStatus("checking");
      void checkSession();
    };
    return (
      <main className="page" role="alert">
        <h1>일시적으로 세션을 확인할 수 없습니다.</h1>
        <p className="description">잠시 후 다시 시도해 주세요.</p>
        <button type="button" onClick={retry}>다시 시도</button>
      </main>
    );
  }
  return <main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>;
}
