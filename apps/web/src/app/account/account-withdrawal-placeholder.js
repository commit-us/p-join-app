"use client";

import { useEffect, useRef, useState } from "react";
import { getWithdrawalStatus, withdrawAccount } from "../../lib/auth/client.js";
import { clearAuthenticated } from "../../lib/auth/session-state.js";
import styles from "./account.module.css";

export default function AccountWithdrawalPlaceholder() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [blockers, setBlockers] = useState(null);
  const [pending, setPending] = useState(false);
  const cancelButton = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    cancelButton.current?.focus();
    function closeOnEscape(event) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  async function openModal() {
    setNotice("");
    setOpen(true);
    setBlockers(null);
    try {
      const result = await getWithdrawalStatus();
      setBlockers(result.data.blockers);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function confirmWithdrawal() {
    setPending(true);
    setNotice("");
    try {
      await withdrawAccount();
      clearAuthenticated();
      window.location.replace("/login");
    } catch (error) {
      setNotice(error.message);
      if (error.code === "WITHDRAWAL_BLOCKED") {
        setBlockers(null);
        try {
          const result = await getWithdrawalStatus();
          setBlockers(result.data.blockers);
        } catch {
          setNotice("프로젝트 관계를 다시 확인해 주세요.");
        }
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
        <button className={styles.withdrawalEntryButton} type="button" onClick={openModal}>회원 탈퇴</button>
      </section>

      {open && (
        <div className={styles.modalOverlay} onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <section className={styles.withdrawalModal} role="dialog" aria-modal="true" aria-labelledby="withdrawal-modal-title" aria-describedby="withdrawal-modal-description">
            <h2 id="withdrawal-modal-title">P Join에서 탈퇴할까요?</h2>
            <p id="withdrawal-modal-description">탈퇴하면 모든 기기에서 로그아웃되며 이 계정으로 다시 로그인할 수 없습니다. 연결된 Google 계정은 30일이 지나 개인정보 정리가 완료되면 다시 사용할 수 있습니다.</p>
            {blockers?.length > 0 && <ul>
              {blockers.map(({ id, title, action }) => (
                <li key={id}><a href={`/project/${id}/settings`}>{title} · {action === "transfer" ? "소유권 이전" : "프로젝트 나가기"}</a></li>
              ))}
            </ul>}
            {notice && <p className={styles.withdrawalNotice} role="status">{notice}</p>}
            <div className={styles.modalActions}>
              <button ref={cancelButton} type="button" onClick={() => setOpen(false)}>취소</button>
              <button className={styles.withdrawalConfirmButton} type="button" disabled={pending || blockers?.length !== 0} onClick={confirmWithdrawal}>회원 탈퇴</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
