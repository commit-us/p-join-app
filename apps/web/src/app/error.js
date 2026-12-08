"use client";

import { useEffect } from "react";
import PageErrorState from "../components/page-error-state";
import { PAGE_ERROR_KIND } from "../lib/api/page-error";

export default function ErrorPage({ error, retry }) {
  useEffect(() => {
    console.error("페이지 렌더링 오류", error, { digest: error?.digest });
  }, [error]);

  return (
    <PageErrorState
      kind={PAGE_ERROR_KIND.TEMPORARY}
      status="500"
      title="페이지를 불러오지 못했습니다"
      description="일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."
      onRetry={retry}
    />
  );
}
