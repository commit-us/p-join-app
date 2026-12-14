"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AUTH_MESSAGES } from "@pjoin/auth-contract";
import { useAuthSession } from "../../components/auth-session";
import { ApiClientError } from "../../lib/api/client";
import { login } from "../../lib/auth/client";
import { safeReturnTo } from "../../lib/auth/return-to";
import styles from "./login.module.css";

const INVALID_CREDENTIALS_MESSAGE = AUTH_MESSAGES.invalidCredentials;
const SERVICE_MESSAGE = AUTH_MESSAGES.serviceUnavailable;

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const destination = safeReturnTo(searchParams.get("returnTo"));
  const { setAuthenticatedUser, status } = useAuthSession();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [credentialError, setCredentialError] = useState("");
  const [serviceError, setServiceError] = useState("");
  const expired = searchParams.get("reason") === "expired";
  const signupSessionFailed = searchParams.get("reason") === "signup-session";
  const passwordChanged = searchParams.get("reason") === "password-changed";
  const googleReason = searchParams.get("reason")?.startsWith("google-")
    ? searchParams.get("reason")
    : null;
  const googleMessages = {
    "google-cancelled": "Google 로그인이 취소되었습니다.",
    "google-invalid": "Google 로그인 요청이 만료되었거나 올바르지 않습니다. 다시 시도해 주세요.",
    "google-conflict": "이 이메일로 가입된 계정이 있습니다. 기존 로그인 방식을 이용해 주세요.",
    "google-withdrawn": "탈퇴한 계정에 연결된 Google 계정입니다. 탈퇴 후 30일이 지나 개인정보 정리가 완료되면 다시 가입할 수 있습니다.",
    "google-failed": "Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    "google-unavailable": "현재 Google 로그인을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    "google-account-unavailable": "이 Google 계정 연결은 현재 사용할 수 없습니다.",
  };
  const signupHref = `/signup?${new URLSearchParams({ returnTo: destination })}`;
  const googleHref = `/api/auth/google?${new URLSearchParams({ returnTo: destination })}`;

  useEffect(() => {
    if (signupSessionFailed) return;
    if (status === "authenticated") router.replace(destination);
  }, [destination, router, signupSessionFailed, status]);

  const canSubmit = loginId.trim().length > 0 && password.length > 0 && !submitting;
  const displayedServiceError = serviceError || (status === "unavailable" ? SERVICE_MESSAGE : "");

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setCredentialError("");
    setServiceError("");

    try {
      const payload = await login(loginId, password);
      await setAuthenticatedUser(payload?.data ?? null);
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
      {googleReason && <p className={styles.serviceError} role="alert">{googleMessages[googleReason]}</p>}
      {displayedServiceError && <p className={styles.serviceError} role="alert">{displayedServiceError}</p>}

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
              src={passwordVisible ? "/password-hidden.svg" : "/password-visibility.svg"}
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

        <div className={styles.loginActions}>
          <button className={styles.loginButton} type="submit" disabled={!canSubmit}>
            {submitting ? "로그인 중" : "로그인"}
          </button>
          <a className={styles.googleButton} href={googleHref}>
            <Image src="/google-g.svg" width={20} height={20} alt="" />
            <span>Google 로그인</span>
          </a>
        </div>
      </form>
      <p className={styles.signupPrompt}>계정이 없으신가요? <Link href={signupHref}>회원가입</Link></p>
    </section>
  );
}
