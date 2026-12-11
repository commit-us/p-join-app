"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuthSession } from "../../../../components/auth-session";
import Dialog from "../../../../components/overlay/Dialog";
import { getProjectMyState, projectMyStateQueryKey } from "../../../../lib/api/projects";
import { buildLoginHref } from "../../../../lib/auth/navigation";
import styles from "../ProjectDetail.module.css";

const blockedLabels = {
  closed: "모집이 마감됐어요",
  stopped: "중단된 프로젝트예요",
  completed: "완료된 프로젝트예요",
};

function selectApplySession({ user, expired }) {
  return { user: user ? { userId: user.userId ?? user.id } : null, expired };
}

export default function ApplyDialog({ projectId, projectTitle, ownerId, recruitmentBlockedReason }) {
  // Keep the form mounted after the first open to preserve its inputs.
  const [open, setOpen] = useState(null);
  const router = useRouter();
  const { status, user, expired, retry, isRefreshing } = useAuthSession({ select: selectApplySession });

  const userId = user?.userId;
  const myState = useQuery({
    queryKey: projectMyStateQueryKey(userId, projectId),
    queryFn: ({ signal }) => getProjectMyState(projectId, signal),
    // ProjectReactionState owns the automatic fetch for this shared query.
    enabled: false,
  });
  const isOwner = status === "authenticated" && userId === ownerId && Boolean(ownerId);
  const blockedLabel = isOwner
    ? "내 프로젝트"
    : blockedLabels[recruitmentBlockedReason] ?? (!ownerId ? "지원할 수 없어요" : undefined);
  const blocked = Boolean(blockedLabel);
  const needsSessionRetry = !blocked && status === "unavailable";
  const needsMyStateRetry = !blocked && status === "authenticated" && !isRefreshing &&
    (myState.isError || (myState.isFetching && !myState.data && myState.errorUpdatedAt > 0));
  const canOpen = !blocked && status === "authenticated" && !isRefreshing && myState.isSuccess;
  const buttonLabel = blockedLabel ?? (needsSessionRetry ? "로그인 상태 다시 확인"
    : needsMyStateRetry ? "지원 상태 다시 확인" : "지원하기");

  useEffect(() => {
    if (status === "checking" || status === "unavailable") return;
    if (status === "authenticated" && !blocked && !canOpen) return;

    const frame = window.requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("apply") !== "1") return;

      url.searchParams.delete("apply");
      window.history.replaceState(null, "", url);
      if (canOpen) setOpen(true);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [blocked, canOpen, status]);

  function handleApply() {
    if (blocked) return;
    if (status === "unauthenticated") {
      router.push(buildLoginHref(`/project/${projectId}?apply=1`, { expired }));
    } else if (status === "unavailable") {
      void retry({ cancelRefetch: false });
    } else if (needsMyStateRetry) {
      void myState.refetch({ cancelRefetch: false });
    } else if (canOpen) {
      setOpen(true);
    }
  }

  return (
    <div className={styles.applyAction}>
      <button
        className={needsSessionRetry || needsMyStateRetry ? `${styles.applyButton} ${styles.applyRetryButton}` : styles.applyButton}
        type="button"
        aria-haspopup={canOpen ? "dialog" : undefined}
        disabled={blocked || status === "checking" ||
          (status === "authenticated" && !canOpen && (!needsMyStateRetry || myState.isFetching))}
        onClick={handleApply}
      >
        {buttonLabel}
      </button>

      {open !== null && (
        <Dialog
          open={open && canOpen}
          onOpenChange={setOpen}
          title="프로젝트 지원하기"
          description={projectTitle}
          footer={(
            <div className={styles.applyDialogActions}>
              <button className={styles.applyButton} type="button" disabled>지원 신청</button>
            </div>
          )}
        >
          <div className={styles.applyFields}>
            <label className={styles.applyComment}>
              지원 코멘트
              <textarea rows={4} placeholder="참여하려는 이유와 기여할 수 있는 내용을 적어주세요." />
            </label>
            <label className={styles.applyConsent}>
              <input type="checkbox" />
              개인정보 수집·이용에 동의합니다.
            </label>
          </div>
        </Dialog>
      )}
    </div>
  );
}
