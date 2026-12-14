"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useAuthSession } from "../../../../components/auth-session";
import Dialog from "../../../../components/overlay/Dialog";
import { cancelProjectApplication, submitProjectApplication } from "../../../../features/applications/api";
import CancelApplicationDialog from "../../../../features/dashboard/CancelApplicationDialog";
import { meApplicationsQueryKey } from "../../../../lib/api/project-list-query-keys";
import { getProjectMyState, projectMyStateQueryKey } from "../../../../lib/api/projects";
import { AUTH_SESSION_QUERY_KEY } from "../../../../lib/auth/queries";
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

const applicationLabels = {
  approved: "지원 승인",
  rejected: "지원 거절",
  cancelled: "지원 취소됨",
};

export default function ApplyDialog(props) {
  const session = useAuthSession({ select: selectApplySession });
  return <ApplicationAction key={`${props.projectId}:${session.user?.userId ?? ""}`} {...props} session={session} />;
}

function ApplicationAction({ projectId, projectTitle, ownerId, recruitmentBlockedReason, session }) {
  const [open, setOpen] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const formId = useId();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { status, user, expired, retry } = session;
  const userId = user?.userId;
  const isAuthenticated = status === "authenticated" && Boolean(userId);
  const isOwner = isAuthenticated && userId === ownerId;
  const stateKey = projectMyStateQueryKey(userId, projectId);
  const myState = useQuery({
    queryKey: stateKey,
    queryFn: ({ signal }) => getProjectMyState(projectId, signal),
    // ProjectReactionState owns automatic fetching for this shared query.
    enabled: false,
  });
  const application = isAuthenticated ? myState.data?.myApplication : undefined;
  const recruitmentLabel = blockedLabels[recruitmentBlockedReason] ?? (!ownerId ? "지원할 수 없어요" : undefined);

  function isCurrentSession(sessionUser) {
    return queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user === sessionUser;
  }

  async function updateApplication(result, sessionUser) {
    if (!isCurrentSession(sessionUser)) return false;
    const filters = { queryKey: stateKey, exact: true };
    await queryClient.cancelQueries(filters);
    if (!isCurrentSession(sessionUser)) return false;
    queryClient.setQueryData(stateKey, current => current && ({
      ...current,
      myApplication: { applicationId: result.id, status: result.status },
    }));
    if (!queryClient.getQueryData(stateKey)) void queryClient.invalidateQueries(filters);
    void queryClient.invalidateQueries({ queryKey: meApplicationsQueryKey(userId), exact: true });
    return true;
  }

  function refreshApplicationOnError(error, { sessionUser }) {
    if (isCurrentSession(sessionUser) &&
        ["DUPLICATE_APPLICATION", "APPLICATION_ALREADY_HANDLED", "INVALID_RESPONSE"].includes(error.code)) {
      void queryClient.invalidateQueries({ queryKey: stateKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: meApplicationsQueryKey(userId), exact: true });
    }
  }

  const submission = useMutation({
    mutationFn: ({ comment }) => submitProjectApplication(projectId, comment),
    onSuccess: async (result, { sessionUser }) => {
      if (!await updateApplication(result, sessionUser)) return;
      setOpen(false);
      setComment("");
      setPrivacyConsent(false);
    },
    onError: refreshApplicationOnError,
  });
  const cancellation = useMutation({
    mutationFn: ({ applicationId }) => cancelProjectApplication(projectId, applicationId),
    onSuccess: (result, { sessionUser }) => updateApplication(result, sessionUser),
    onError: refreshApplicationOnError,
  });

  const canCancel = !isOwner && application?.status === "pending";
  const blockedLabel = isOwner ? "내 프로젝트"
    : canCancel ? undefined
      : applicationLabels[application?.status] ?? recruitmentLabel;
  const blocked = Boolean(blockedLabel);
  const needsSessionRetry = !blocked && status === "unavailable";
  const needsMyStateRetry = !blocked && !canCancel && isAuthenticated && myState.isError;
  const canOpen = !blocked && isAuthenticated && myState.isSuccess && application === null;
  const isChecking = status === "checking" || (isAuthenticated && !blocked && !canCancel &&
    !canOpen && !needsMyStateRetry);
  const buttonLabel = blockedLabel ?? (canCancel ? "지원 취소"
    : needsSessionRetry ? "로그인 상태 다시 확인"
      : needsMyStateRetry ? "지원 상태 다시 확인"
        : isChecking ? "지원 상태 확인 중…" : "지원하기");
  const canSubmit = canOpen && Boolean(comment.trim()) && privacyConsent && !submission.isPending;
  const errorMessage = submission.error?.message;
  const buttonClassName = [
    styles.applyButton,
    canCancel && styles.applyCancelButton,
    (needsSessionRetry || needsMyStateRetry) && styles.applyRetryButton,
  ].filter(Boolean).join(" ");

  async function handleCancel() {
    const sessionUser = queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
    if (!canCancel || (sessionUser?.userId ?? sessionUser?.id) !== userId) {
      throw new Error("취소할 수 있는 지원 내역이 없습니다.");
    }
    await cancellation.mutateAsync({ applicationId: application.applicationId, sessionUser });
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    const sessionUser = queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
    if ((sessionUser?.userId ?? sessionUser?.id) !== userId) return;
    submission.mutate({ comment: comment.trim(), sessionUser });
  }

  useEffect(() => {
    if (status === "checking" || status === "unavailable") return;
    if (status === "authenticated" && !blocked && !canOpen && !canCancel) return;

    const frame = window.requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("apply") !== "1") return;

      url.searchParams.delete("apply");
      window.history.replaceState(null, "", url);
      if (canOpen) setOpen(true);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [blocked, canCancel, canOpen, status]);

  function handleApply() {
    if (blocked) return;
    if (canCancel) {
      setCancelOpen(true);
    } else if (status === "unauthenticated") {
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
        className={buttonClassName}
        type="button"
        aria-haspopup={canOpen || canCancel ? "dialog" : undefined}
        disabled={blocked || isChecking || (needsMyStateRetry && myState.isFetching)}
        onClick={handleApply}
      >
        {buttonLabel}
      </button>

      {cancelOpen && (
        <CancelApplicationDialog
          project={{ title: projectTitle }}
          onClose={() => setCancelOpen(false)}
          onConfirm={handleCancel}
        />
      )}

      {open !== null && (
        <Dialog
          open={open && canOpen}
          onOpenChange={nextOpen => {
            if (!submission.isPending) setOpen(nextOpen);
          }}
          title="프로젝트 지원하기"
          description={projectTitle}
          footer={(
            <div className={styles.applyDialogActions}>
              <button
                className={styles.applyButton}
                type="submit"
                form={formId}
                disabled={!canSubmit}
              >
                {submission.isPending ? "지원 중…" : "지원 신청"}
              </button>
            </div>
          )}
        >
          <form id={formId} className={styles.applyFields} onSubmit={handleSubmit}>
            <label className={styles.applyComment}>
              지원 코멘트
              <textarea
                rows={4}
                required
                value={comment}
                disabled={submission.isPending}
                onChange={event => setComment(event.target.value)}
                placeholder="참여하려는 이유와 기여할 수 있는 내용을 적어주세요."
              />
            </label>
            <label className={styles.applyConsent}>
              <input
                type="checkbox"
                required
                checked={privacyConsent}
                disabled={submission.isPending}
                onChange={event => setPrivacyConsent(event.target.checked)}
              />
              개인정보 수집·이용에 동의합니다.
            </label>
            {errorMessage && <p role="alert">{errorMessage}</p>}
          </form>
        </Dialog>
      )}
    </div>
  );
}
