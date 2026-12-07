"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AUTH_MESSAGES } from "@pjoin/auth-contract";
import { ApiClientError } from "../../lib/api/client";
import { getCurrentUser, login } from "../../lib/auth/client";
import { safeReturnTo } from "../../lib/auth/return-to";
import { markAuthenticated } from "../../lib/auth/session-state";
import styles from "./login.module.css";

const INVALID_CREDENTIALS_MESSAGE = AUTH_MESSAGES.invalidCredentials;
const SERVICE_MESSAGE = AUTH_MESSAGES.serviceUnavailable;

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const destination = safeReturnTo(searchParams.get("returnTo"));
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [credentialError, setCredentialError] = useState("");
  const [serviceError, setServiceError] = useState("");
  const expired = searchParams.get("reason") === "expired";
  const signupSessionFailed = searchParams.get("reason") === "signup-session";
  const passwordChanged = searchParams.get("reason") === "password-changed";
  const signupHref = `/signup?${new URLSearchParams({ returnTo: destination })}`;

  useEffect(() => {
    if (signupSessionFailed) return undefined;
    let active = true;
    getCurrentUser({ notifyOnUnauthenticated: false })
      .then(() => {
        if (active) {
          markAuthenticated();
          router.replace(destination);
        }
      })
      .catch((requestError) => {
        if (!active || requestError.status === 401) return;
        if (requestError.status >= 500 ||
            ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(requestError.code)) {
          setServiceError(SERVICE_MESSAGE);
        }
      });
    return () => { active = false; };
  }, [destination, router, signupSessionFailed]);

  const canSubmit = loginId.trim().length > 0 && password.length > 0 && !submitting;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setCredentialError("");
    setServiceError("");

    try {
      await login(loginId, password);
      markAuthenticated();
      router.replace(destination);
      router.refresh();
    } catch (requestError) {
      setPassword("");
      if (requestError instanceof ApiClientError &&
          (requestError.code === "INVALID_CREDENTIALS" || requestError.status === 400)) {
        setCredentialError(INVALID_CREDENTIALS_MESSAGE);
      } else if (requestError instanceof ApiClientError &&
          (requestError.status >= 500 ||
            ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(requestError.code))) {
        setServiceError(SERVICE_MESSAGE);
      } else {
        setServiceError("로그인할 수 없습니다. 다시 시도해 주세요.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.loginSection} aria-labelledby="login-title">
      <h1 id="login-title" className={styles.title}>로그인</h1>
      <p className={styles.description}>계정에 로그인해 프로젝트 협업을 이어가세요.</p>
      {expired && <p className={styles.sessionNotice}>로그인이 만료되었습니다. 다시 로그인해 주세요.</p>}
      {signupSessionFailed && (
        <p className={styles.sessionNotice}>계정은 생성되었습니다. 새 계정으로 로그인해 주세요.</p>
      )}
      {passwordChanged && (
        <p className={styles.sessionNotice}>비밀번호가 변경되었습니다. 다시 로그인해 주세요.</p>
      )}
      {serviceError && <p className={styles.serviceError} role="alert">{serviceError}</p>}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <label className={styles.fieldLabel} htmlFor="loginId">ID 또는 이메일</label>
        <input
          className={styles.input}
          id="loginId"
          name="loginId"
          type="text"
          autoComplete="username"
          placeholder="ID 또는 이메일 입력"
          value={loginId}
          onChange={(event) => { setLoginId(event.target.value); setCredentialError(""); }}
        />

        <label className={`${styles.fieldLabel} ${styles.passwordLabel}`} htmlFor="password">비밀번호</label>
        <div className={styles.passwordField}>
          <input
            className={styles.input}
            id="password"
            name="password"
            type={passwordVisible ? "text" : "password"}
            autoComplete="current-password"
            placeholder="비밀번호 입력"
            value={password}
            aria-describedby={credentialError ? "login-error" : undefined}
            aria-invalid={Boolean(credentialError)}
            onChange={(event) => { setPassword(event.target.value); setCredentialError(""); }}
          />
          <button
            className={styles.visibilityButton}
            type="button"
            aria-label={passwordVisible ? "비밀번호 숨기기" : "비밀번호 표시"}
            aria-pressed={passwordVisible}
            onClick={() => setPasswordVisible((visible) => !visible)}
          >
            <Image
              src={passwordVisible ? "/password-visibility.svg" : "/password-hidden.svg"}
              width={16}
              height={16}
              alt=""
            />
          </button>
        </div>

        <div className={styles.messageSlot}>
          {credentialError && (
            <p id="login-error" className={styles.error} role="alert">{credentialError}</p>
          )}
        </div>

        <button className={styles.loginButton} type="submit" disabled={!canSubmit}>
          {submitting ? "로그인 중" : "로그인"}
        </button>
      </form>

      <p className={styles.or}>또는</p>
      <button className={styles.googleButton} type="button" disabled title="준비 중인 기능입니다.">
        Google로 계속하기
        <span className={styles.soon}>준비 중</span>
      </button>
      <p className={styles.signupPrompt}>계정이 없으신가요? <Link href={signupHref}>회원가입</Link></p>
    </section>
  );
}
