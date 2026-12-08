"use client";

import "./globals.css";
import { useEffect } from "react";
import PageErrorState from "../components/page-error-state";
import { PAGE_ERROR_KIND } from "../lib/api/page-error";

export default function GlobalError({ error, retry }) {
  useEffect(() => {
    console.error("전역 렌더링 오류", error, { digest: error?.digest });
  }, [error]);

  return (
    <html lang="ko">
      <body>
        <title>서비스 오류 | P Join</title>
        <PageErrorState
          kind={PAGE_ERROR_KIND.TEMPORARY}
          status="500"
          title="서비스를 불러오지 못했습니다"
          description="일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."
          onRetry={retry}
          backHref="/"
        />
      </body>
    </html>
  );
}
