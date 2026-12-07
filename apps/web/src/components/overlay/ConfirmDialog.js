"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Dialog from "./Dialog";
import styles from "./ConfirmDialog.module.css";

function OpenConfirmDialog({
  onOpenChange,
  onConfirm,
  confirmLabel,
  cancelLabel = "취소",
  pendingLabel = "처리 중…",
  errorMessage = "처리하지 못했습니다. 다시 시도해 주세요.",
  destructive = false,
  children,
  showCloseButton = false,
  dismissOnEscape = true,
  dismissOnBackdrop = true,
  ...dialogProps
}) {
  const cancelRef = useRef(null);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function dismiss() {
    if (!submitting.current) onOpenChange(false);
  }

  async function confirm() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(false);

    try {
      await onConfirm();
    } catch {
      if (mounted.current) setError(true);
      return;
    } finally {
      submitting.current = false;
      if (mounted.current) setPending(false);
    }

    if (mounted.current) onOpenChange(false);
  }

  return (
    <Dialog
      {...dialogProps}
      open
      onOpenChange={dismiss}
      initialFocusRef={cancelRef}
      showCloseButton={showCloseButton}
      closeDisabled={pending}
      dismissOnEscape={dismissOnEscape && !pending}
      dismissOnBackdrop={dismissOnBackdrop && !pending}
      footer={(
        <div className={styles.actions}>
          <button ref={cancelRef} type="button" aria-disabled={pending} onClick={dismiss}>
            {cancelLabel}
          </button>
          <button type="button" aria-disabled={pending} data-destructive={destructive} onClick={confirm}>
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      )}
    >
      {error ? (
        <>
          {children}
          <p className={styles.error} role="alert">{errorMessage}</p>
        </>
      ) : children}
    </Dialog>
  );
}

export default function ConfirmDialog({ open, ...props }) {
  return open ? <OpenConfirmDialog {...props} /> : null;
}
