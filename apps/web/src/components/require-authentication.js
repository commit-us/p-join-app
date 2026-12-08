"use client";

import { PAGE_ERROR_KIND } from "../lib/api/page-error";
import { useAuthSession } from "./auth-session";
import PageErrorState from "./page-error-state";

export default function RequireAuthentication({ children }) {
  const { expired, retry, status } = useAuthSession();

  if (status === "authenticated") return children;
  if (status === "unauthenticated") {
    return (
      <PageErrorState
        kind={PAGE_ERROR_KIND.UNAUTHENTICATED}
        title={expired ? "로그인이 만료되었습니다" : undefined}
        description={expired
          ? "계속하려면 다시 로그인해 주세요. 로그인 후 이 화면으로 돌아옵니다."
          : undefined}
        expired={expired}
      />
    );
  }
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
