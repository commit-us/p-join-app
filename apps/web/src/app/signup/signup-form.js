"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AUTH_MESSAGES, AUTH_RULES, hasNullByte, textLength } from "@pjoin/auth-contract";
import { ApiClientError } from "../../lib/api/client";
import { getCurrentUser, signup } from "../../lib/auth/client";
import { safeReturnTo } from "../../lib/auth/return-to";
import { markAuthenticated } from "../../lib/auth/session-state";
import styles from "./signup.module.css";

const FIELD_NAMES = new Set(["loginId", "password", "email", "nickname"]);
const SERVICE_MESSAGE = AUTH_MESSAGES.serviceUnavailable;

function validate(values) {
  const errors = {};
  if (hasNullByte(values.loginId)) {
    errors.loginId = "ID 입력값을 확인해 주세요.";
  } else if (textLength(values.loginId.trim()) < AUTH_RULES.loginId.minLength ||
      textLength(values.loginId.trim()) > AUTH_RULES.loginId.maxLength ||
      !AUTH_RULES.loginId.pattern.test(values.loginId.trim())) {
    errors.loginId = AUTH_MESSAGES.signupLoginIdClient;
  }
  if (hasNullByte(values.password)) {
    errors.password = "비밀번호 입력값을 확인해 주세요.";
  } else if (textLength(values.password) < AUTH_RULES.password.minLength ||
      textLength(values.password) > AUTH_RULES.password.maxLength) {
    errors.password = AUTH_MESSAGES.passwordClient;
  }
  if (hasNullByte(values.email)) {
    errors.email = "이메일 입력값을 확인해 주세요.";
  } else if (textLength(values.email.trim()) > AUTH_RULES.email.maxLength ||
      !AUTH_RULES.email.pattern.test(values.email.trim())) {
    errors.email = AUTH_MESSAGES.email;
  }
  const nicknameLength = textLength(values.nickname.trim());
  if (hasNullByte(values.nickname)) {
    errors.nickname = "닉네임 입력값을 확인해 주세요.";
  } else if (nicknameLength < AUTH_RULES.nickname.minLength || nicknameLength > AUTH_RULES.nickname.maxLength) {
    errors.nickname = AUTH_MESSAGES.nicknameClient;
  }
  return errors;
}

export default function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const destination = safeReturnTo(searchParams.get("returnTo"));
  const [values, setValues] = useState({ loginId: "", password: "", email: "", nickname: "" });
  const [errors, setErrors] = useState({});
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serviceError, setServiceError] = useState("");

  useEffect(() => {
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
  }, [destination, router]);

  const validationErrors = validate(values);
  const canSubmit = Object.values(values).every((value) => value.length > 0) &&
    Object.keys(validationErrors).length === 0 && !submitting;
  const loginHref = `/login?${new URLSearchParams({ returnTo: destination })}`;

  function updateField(field, value) {
    const nextValues = { ...values, [field]: value };
    const nextErrors = validate(nextValues);
    setValues(nextValues);
    setErrors((current) => ({
      ...current,
      [field]: nextErrors[field],
    }));
    setServiceError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;

    const nextErrors = validate(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});
    setServiceError("");
    try {
      await signup({
        loginId: values.loginId.trim(),
        password: values.password,
        email: values.email.trim(),
        nickname: values.nickname.trim(),
      });
      markAuthenticated();
      router.replace(destination);
      router.refresh();
    } catch (requestError) {
      if (requestError instanceof ApiClientError && requestError.accountMayExist) {
        const params = new URLSearchParams({ returnTo: destination, reason: "signup-session" });
        router.replace(`/login?${params}`);
      } else if (requestError instanceof ApiClientError &&
          ["INVALID_INPUT", "DUPLICATE_ACCOUNT"].includes(requestError.code) &&
          FIELD_NAMES.has(requestError.field)) {
        setErrors({ [requestError.field]: requestError.message });
      } else if (requestError instanceof ApiClientError &&
          (requestError.status >= 500 || ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(requestError.code))) {
        setServiceError(SERVICE_MESSAGE);
      } else {
        setServiceError(requestError instanceof ApiClientError
          ? requestError.message
          : "계정을 만들 수 없습니다. 다시 시도해 주세요.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.signupSection} aria-labelledby="signup-title">
      <h1 id="signup-title" className={styles.title}>회원가입</h1>
      <p className={styles.description}>계정을 만들고 프로젝트 협업을 시작하세요.</p>
      {serviceError && <p className={styles.serviceError} role="alert">{serviceError}</p>}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <Field
          id="loginId"
          label="ID"
          autoComplete="username"
          placeholder="영문 소문자, 숫자, 밑줄 4~20자"
          value={values.loginId}
          error={errors.loginId}
          disabled={submitting}
          onChange={(value) => updateField("loginId", value)}
        />

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="password">비밀번호</label>
          <div className={styles.passwordField}>
            <input
              className={styles.input}
              id="password"
              name="password"
              type={passwordVisible ? "text" : "password"}
              autoComplete="new-password"
              placeholder="8자 이상 입력"
              value={values.password}
              aria-describedby={errors.password ? "password-error" : undefined}
              aria-invalid={Boolean(errors.password)}
              onChange={(event) => updateField("password", event.target.value)}
              disabled={submitting}
            />
            <button
              className={styles.visibilityButton}
              type="button"
              aria-label={passwordVisible ? "비밀번호 숨기기" : "비밀번호 표시"}
              aria-pressed={passwordVisible}
              disabled={submitting}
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
          <ErrorMessage id="password-error" message={errors.password} />
        </div>

        <Field
          id="email"
          label="이메일"
          type="email"
          autoComplete="email"
          placeholder="example@email.com"
          value={values.email}
          error={errors.email}
          disabled={submitting}
          onChange={(value) => updateField("email", value)}
        />
        <Field
          id="nickname"
          label="닉네임"
          autoComplete="nickname"
          placeholder="2~20자 입력"
          value={values.nickname}
          error={errors.nickname}
          disabled={submitting}
          onChange={(value) => updateField("nickname", value)}
        />

        <button className={styles.signupButton} type="submit" disabled={!canSubmit}>
          {submitting ? "계정 만드는 중" : "계정 만들기"}
        </button>
      </form>

      <p className={styles.loginPrompt}>이미 계정이 있으신가요? <Link href={loginHref}>로그인</Link></p>
    </section>
  );
}

function Field({ id, label, type = "text", autoComplete, placeholder, value, error, disabled, onChange }) {
  return (
    <div className={styles.fieldGroup}>
      <label className={styles.fieldLabel} htmlFor={id}>{label}</label>
      <input
        className={styles.input}
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
      <ErrorMessage id={`${id}-error`} message={error} />
    </div>
  );
}

function ErrorMessage({ id, message }) {
  return <div className={styles.messageSlot}>{message && <p id={id} className={styles.error} role="alert">{message}</p>}</div>;
}
