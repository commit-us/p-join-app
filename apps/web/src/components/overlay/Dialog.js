"use client";

import { useEffectEvent, useId, useLayoutEffect, useRef } from "react";
import styles from "./Dialog.module.css";
import isDialogBackdrop from "./isDialogBackdrop";
import showScrollLockedDialog from "./showScrollLockedDialog";

export default function Dialog({
  open,
  onOpenChange,
  title,
  description,
  ariaLabel,
  children = null,
  footer = null,
  width,
  height,
  className,
  initialFocusRef,
  showCloseButton = true,
  closeDisabled = false,
  dismissOnEscape = true,
  dismissOnBackdrop = true,
}) {
  const dialogRef = useRef(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const focusInitialElement = useEffectEvent(() => initialFocusRef?.current?.focus({ preventScroll: true }));

  useLayoutEffect(() => {
    if (!open) return;

    const closeDialog = showScrollLockedDialog(dialogRef.current);
    focusInitialElement();
    return closeDialog;
  }, [open]);

  function handleCancel(event) {
    if (event.target !== event.currentTarget) return;

    event.preventDefault();
    if (dismissOnEscape) onOpenChange(false);
  }

  function handleClose(event) {
    if (event.target === event.currentTarget && open && !event.currentTarget.open) {
      onOpenChange(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={[styles.dialog, className].filter(Boolean).join(" ")}
      style={{ width, height }}
      aria-label={ariaLabel}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onClose={handleClose}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.button === 0 && isDialogBackdrop(event);
      }}
      onClick={(event) => {
        if (dismissOnBackdrop && pressedBackdrop.current && isDialogBackdrop(event)) {
          onOpenChange(false);
        }
        pressedBackdrop.current = false;
      }}
    >
      <div className={styles.layout}>
        {(title || description || showCloseButton) && (
          <header className={styles.header}>
            <div className={styles.heading}>
              {title && <h2 className={styles.title} id={titleId}>{title}</h2>}
              {description && <div className={styles.description} id={descriptionId}>{description}</div>}
            </div>
            {showCloseButton && (
              <button
                className={styles.close}
                type="button"
                aria-label="닫기"
                disabled={closeDisabled}
                onClick={() => onOpenChange(false)}
              >
                <span className={styles.closeIcon} aria-hidden="true" />
              </button>
            )}
          </header>
        )}
        {children !== null && <div className={styles.body}>{children}</div>}
        {footer !== null && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </dialog>
  );
}
