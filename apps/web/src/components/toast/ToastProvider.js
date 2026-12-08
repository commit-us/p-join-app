"use client";

import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import styles from "./ToastProvider.module.css";

const ToastContext = createContext(null);
const defaultDuration = 3_000;

function Toast({ toast, onExpire }) {
  const { id, duration, tone, message } = toast;

  useEffect(() => {
    const timer = window.setTimeout(() => onExpire(id), duration);
    return () => window.clearTimeout(timer);
  }, [duration, id, onExpire]);

  return (
    <div className={styles.toast} data-tone={tone} style={{ "--toast-duration": `${duration}ms` }}>
      {tone === "error" ? (
        <span className={`${styles.icon} ${styles.errorIcon}`} aria-hidden="true" />
      ) : (
        <Image className={styles.icon} src="/ic-check-circle.svg" alt="" width={16} height={16} unoptimized />
      )}
      <span className={styles.message}>{message}</span>
    </div>
  );
}

export function ToastProvider({ children }) {
  const nextId = useRef(0);
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((message, { tone = "success", duration = defaultDuration } = {}) => {
    if (typeof message !== "string" || !message.trim()) return;

    const nextToast = { id: nextId.current++, message, tone, duration };
    setToasts((current) => [...current, nextToast]);
  }, []);

  const expireToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div className={styles.viewport} aria-hidden="true">
        {toasts.map((toast) => <Toast key={toast.id} toast={toast} onExpire={expireToast} />)}
      </div>
      <div className={styles.announcements}>
        <div role="status" aria-atomic="false" aria-relevant="additions">
          {toasts.filter(({ tone }) => tone !== "error").map(({ id, message }) => <p key={id}>{message}</p>)}
        </div>
        <div role="alert" aria-atomic="false" aria-relevant="additions">
          {toasts.filter(({ tone }) => tone === "error").map(({ id, message }) => <p key={id}>{message}</p>)}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) throw new Error("useToast는 ToastProvider 안에서 사용해야 합니다.");
  return showToast;
}
