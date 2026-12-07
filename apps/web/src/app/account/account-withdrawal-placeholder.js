"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./account.module.css";

export default function AccountWithdrawalPlaceholder() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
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

  function openModal() {
    setNotice("");
    setOpen(true);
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
            <p id="withdrawal-modal-description">탈퇴하면 현재 세션이 종료되고 이 계정으로 다시 로그인할 수 없습니다.</p>
            {notice && <p className={styles.withdrawalNotice} role="status">{notice}</p>}
            <div className={styles.modalActions}>
              <button ref={cancelButton} type="button" onClick={() => setOpen(false)}>취소</button>
              <button className={styles.withdrawalConfirmButton} type="button" onClick={() => setNotice("회원 탈퇴 기능은 아직 준비 중입니다.")}>회원 탈퇴</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
