"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useAuthSession } from "../../../../components/auth-session";
import Dialog from "../../../../components/overlay/Dialog";
import { buildLoginHref } from "../../../../lib/auth/navigation";
import styles from "../ProjectDetail.module.css";

export default function ApplyDialog({ projectId, projectTitle, ownerId, recruitmentBlockedReason }) {
  const [open, setOpen] = useState(false);
  const hintId = useId();
  const router = useRouter();
  const { status, user, expired, retry } = useAuthSession();

  let blockedReason = recruitmentBlockedReason;
  if (!blockedReason && !ownerId) {
    blockedReason = "모집자 정보를 확인할 수 없어 지원할 수 없습니다.";
  }
  if (!blockedReason && status === "authenticated" && user.id === ownerId) {
    blockedReason = "본인이 모집하는 프로젝트에는 지원할 수 없습니다.";
  }

  const canOpen = !blockedReason && status === "authenticated";

  useEffect(() => {
    if (status === "checking" || status === "unavailable") return;

    const frame = window.requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("apply") !== "1") return;

      url.searchParams.delete("apply");
      window.history.replaceState(null, "", url);
      if (canOpen) setOpen(true);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [canOpen, status]);

  let hint = blockedReason;
  if (!hint) {
    switch (status) {
      case "checking":
        hint = "로그인 상태를 확인하는 중입니다.";
        break;
      case "unavailable":
        hint = "로그인 상태를 확인하지 못했습니다.";
        break;
      case "unauthenticated":
        hint = "로그인 후 이 프로젝트로 돌아옵니다.";
        break;
      default:
        hint = "지원 코멘트와 개인정보 동의가 필요합니다.";
    }
  }

  function handleApply() {
    if (blockedReason) return;
    if (status === "unauthenticated") {
      router.push(buildLoginHref(`/project/${projectId}?apply=1`, { expired }));
    } else if (status === "unavailable") {
      void retry({ cancelRefetch: false });
    } else if (canOpen) {
      setOpen(true);
    }
  }

  return (
    <div className={styles.applyAction}>
      <button
        className={styles.applyButton}
        type="button"
        aria-describedby={hintId}
        aria-haspopup={canOpen ? "dialog" : undefined}
        disabled={Boolean(blockedReason) || status === "checking"}
        onClick={handleApply}
      >
        {!blockedReason && status === "unavailable" ? "로그인 상태 다시 확인" : "지원하기"}
      </button>
      <p className={styles.applyHint} id={hintId}>{hint}</p>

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
    </div>
  );
}
