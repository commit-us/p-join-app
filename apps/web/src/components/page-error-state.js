"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  classifyPageError,
  PAGE_ERROR_KIND,
  PAGE_ERROR_PRESETS,
  pageErrorStatus,
} from "../lib/api/page-error";
import { buildLoginHref } from "../lib/auth/navigation";
import PageErrorContent from "./page-error-content";
import PreviousPageButton from "./previous-page-button";
import styles from "./page-error-state.module.css";

const SYNC_RETRY_LOCK_MS = 1_000;

export default function PageErrorState({
  kind,
  status,
  title,
  description,
  onRetry,
  backHref = "/project",
  expired = false,
}) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const retryUnlockTimer = useRef(null);
  const preset = PAGE_ERROR_PRESETS[kind] ?? PAGE_ERROR_PRESETS[PAGE_ERROR_KIND.UNEXPECTED];
  const displayedStatus = status ?? preset.status;

  useEffect(() => () => {
    if (retryUnlockTimer.current !== null) clearTimeout(retryUnlockTimer.current);
  }, []);

  function goToLogin() {
    const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    router.replace(buildLoginHref(returnTo, { expired }));
  }

  function retry() {
    if (retrying) return;
    setRetrying(true);
    try {
      const result = onRetry ? onRetry() : router.refresh();
      if (result && typeof result.then === "function") {
        Promise.resolve(result).then(
          () => setRetrying(false),
          () => setRetrying(false),
        );
      } else {
        retryUnlockTimer.current = setTimeout(() => {
          retryUnlockTimer.current = null;
          setRetrying(false);
        }, SYNC_RETRY_LOCK_MS);
      }
    } catch (error) {
      setRetrying(false);
      console.error("오류 복구 요청 실패", error);
    }
  }

  let actions;
  if (kind === PAGE_ERROR_KIND.UNAUTHENTICATED) {
    actions = (
      <>
        <button className={styles.primaryAction} type="button" onClick={goToLogin}>로그인</button>
        <PreviousPageButton className={styles.secondaryAction} backHref={backHref} />
      </>
    );
  } else if (kind === PAGE_ERROR_KIND.FORBIDDEN) {
    actions = (
      <>
        <PreviousPageButton className={styles.primaryAction} backHref={backHref} />
        <Link className={styles.secondaryAction} href="/project">프로젝트 목록</Link>
      </>
    );
  } else if (kind === PAGE_ERROR_KIND.NOT_FOUND) {
    actions = (
      <>
        <Link className={styles.primaryAction} href="/project">프로젝트 목록</Link>
        <PreviousPageButton className={styles.secondaryAction} backHref={backHref} />
      </>
    );
  } else if ([
    PAGE_ERROR_KIND.NETWORK,
    PAGE_ERROR_KIND.INVALID_RESPONSE,
    PAGE_ERROR_KIND.TEMPORARY,
  ].includes(kind)) {
    actions = (
      <>
        <button
          className={styles.primaryAction}
          type="button"
          disabled={retrying}
          onClick={retry}
        >
          {retrying ? "다시 시도 중" : "다시 시도"}
        </button>
        <PreviousPageButton className={styles.secondaryAction} backHref={backHref} />
      </>
    );
  } else {
    actions = (
      <>
        <PreviousPageButton className={styles.primaryAction} backHref={backHref} />
        <Link className={styles.secondaryAction} href="/project">프로젝트 목록</Link>
      </>
    );
  }

  return (
    <PageErrorContent
      status={displayedStatus}
      title={title ?? preset.title}
      description={description ?? preset.description}
      icon={preset.icon}
      announce={[
        PAGE_ERROR_KIND.NETWORK,
        PAGE_ERROR_KIND.INVALID_RESPONSE,
        PAGE_ERROR_KIND.TEMPORARY,
        PAGE_ERROR_KIND.UNEXPECTED,
      ].includes(kind)}
    >
      {actions}
    </PageErrorContent>
  );
}

export function ApiPageErrorState({ error, ...props }) {
  const kind = classifyPageError(error);
  useEffect(() => {
    if ([
      PAGE_ERROR_KIND.NETWORK,
      PAGE_ERROR_KIND.INVALID_RESPONSE,
      PAGE_ERROR_KIND.TEMPORARY,
    ].includes(kind)) {
      console.error("API 페이지 오류", {
        status: error?.status,
        code: error?.code,
        requestId: error?.requestId,
      });
    }
  }, [error, kind]);
  return <PageErrorState kind={kind} status={pageErrorStatus(error, kind)} {...props} />;
}
