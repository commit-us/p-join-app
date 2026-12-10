"use client";

import { useEffect, useRef, useState } from "react";
import Dialog from "../../components/overlay/Dialog";
import { getWithdrawalStatus, withdrawAccount } from "../../lib/auth/client.js";
import { clearAuthenticated } from "../../lib/auth/session-state.js";
import styles from "./account.module.css";

export default function AccountWithdrawalPlaceholder() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [blockers, setBlockers] = useState(null);
  const [checking, setChecking] = useState(false);
  const [showChecking, setShowChecking] = useState(false);
  const [pending, setPending] = useState(false);
  const cancelButton = useRef(null);
  const eligibilityRequest = useRef(null);

  const entryButton = useRef(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      entryButton.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => () => eligibilityRequest.current?.abort(), []);

  function dismiss() {
    if (pending) return;
    eligibilityRequest.current?.abort();
    restoreFocus.current = true;
    setOpen(false);
  }

  async function checkEligibility() {
    eligibilityRequest.current?.abort();
    const controller = new AbortController();
    eligibilityRequest.current = controller;
    setNotice("");
    setChecking(true);
    setShowChecking(false);
    setBlockers(null);
    const timer = window.setTimeout(() => {
      if (!controller.signal.aborted) setShowChecking(true);
    }, 500);
    controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    try {
      const result = await getWithdrawalStatus({ signal: controller.signal });
      if (!controller.signal.aborted) setBlockers(result.data.blockers);
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error.message);
    } finally {
      window.clearTimeout(timer);
      if (!controller.signal.aborted) setChecking(false);
    }
  }

  async function confirmWithdrawal() {
    setPending(true);
    setNotice("");
    try {
      await withdrawAccount(blockers.filter(({ action }) => action === "delete").map(({ id }) => id));
      clearAuthenticated();
      window.location.replace("/login");
    } catch (error) {
      setNotice(error.message);
      if (["WITHDRAWAL_BLOCKED", "WITHDRAWAL_CHANGED"].includes(error.code)) {
        await checkEligibility();
      }
      setPending(false);
    }
  }

  return (
    <>
      <section className={`${styles.card} ${styles.accountManagementCard}`} aria-labelledby="account-management-title">
        <div>
          <h2 id="account-management-title">계정 관리</h2>
          <p>계정 탈퇴 후에는 이 계정으로 다시 로그인할 수 없습니다.</p>
        </div>
        <button ref={entryButton} className={styles.withdrawalEntryButton} type="button" onClick={() => { setOpen(true); void checkEligibility(); }}>회원 탈퇴</button>
      </section>

      <Dialog
        open={open}
        onOpenChange={dismiss}
        title="P Join에서 탈퇴할까요?"
        description="탈퇴하면 모든 기기에서 로그아웃되며 이 계정으로 다시 로그인할 수 없습니다. 연결된 Google 계정은 30일이 지나 개인정보 정리가 완료되면 다시 사용할 수 있습니다."
        width={520}
        initialFocusRef={cancelButton}
        showCloseButton={false}
        dismissOnEscape={!pending}
        dismissOnBackdrop={!pending}
        footer={
          <div className={styles.modalActions}>
            <button ref={cancelButton} type="button" disabled={pending} onClick={dismiss}>취소</button>
            {!checking && !pending && blockers === null && notice && (
              <button type="button" onClick={checkEligibility}>다시 확인</button>
            )}
            <button className={styles.withdrawalConfirmButton} type="button" disabled={pending || blockers === null || blockers.some(({ action }) => action !== "delete")} onClick={confirmWithdrawal}>회원 탈퇴</button>
          </div>
        }
      >
        {blockers?.some(({ action }) => action === "delete") && (
          <div>
            <p>탈퇴하면 아래 프로젝트와 관련 데이터가 삭제됩니다.</p>
            <ul>{blockers.filter(({ action }) => action === "delete").map(({ id, title }) => (
              <li key={id}>{title}</li>
            ))}</ul>
          </div>
        )}
        {blockers?.some(({ action }) => action !== "delete") && <ul>
          {blockers.filter(({ action }) => action !== "delete").map(({ id, title, action }) => (
            <li key={id}><a href={`/project/${id}/settings`}>{title} · {action === "transfer" ? "소유권 이전" : "프로젝트 나가기"}</a></li>
          ))}
        </ul>}
        {checking && showChecking && <p role="status">탈퇴 조건을 확인하는 중…</p>}
        {pending && !checking && <p role="status">회원 탈퇴 처리 중…</p>}
        {notice && <p className={styles.withdrawalNotice} role="status">{notice}</p>}
      </Dialog>
    </>
  );
}
