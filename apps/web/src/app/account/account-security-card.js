import Image from "next/image";
import styles from "./account.module.css";

function PasswordVisibilityButton({ visible, onClick, label, disabled }) {
  return (
    <button className={styles.visibilityButton} type="button" aria-label={`${label} ${visible ? "숨기기" : "표시"}`} aria-pressed={visible} onClick={onClick} disabled={disabled}>
      <Image src={visible ? "/password-visibility.svg" : "/password-hidden.svg"} width={16} height={16} alt="" />
    </button>
  );
}

export default function AccountSecurityCard({
  changingPassword,
  mutationPending,
  errors,
  onPasswordChange,
  onPasswordSubmit,
  onTogglePassword,
  onWebsiteChange,
  passwords,
  passwordVisible,
  websiteUrl,
}) {
  return (
    <section className={`${styles.card} ${styles.securityCard}`} aria-labelledby="security-title">
      <label htmlFor="websiteUrl">외부 포트폴리오 URL</label>
      <div className={styles.urlField}>
        <Image src="/portfolio-link.svg" width={16} height={16} alt="" />
        <input id="websiteUrl" name="websiteUrl" form="profile-form" type="url" placeholder="https://" value={websiteUrl} disabled={mutationPending} aria-invalid={Boolean(errors.websiteUrl)} aria-describedby={errors.websiteUrl ? "url-error" : undefined} onChange={(event) => onWebsiteChange(event.target.value)} />
      </div>
      {errors.websiteUrl && <p id="url-error" className={styles.error} role="alert">{errors.websiteUrl}</p>}

      <form className={styles.passwordForm} onSubmit={onPasswordSubmit} noValidate>
        <h2 id="security-title"><Image src="/password-key.svg" width={16} height={16} alt="" /><span>비밀번호 변경</span></h2>
        {errors.form && <p className={styles.error} role="alert">{errors.form}</p>}
        <div className={styles.passwordRow}>
          <div className={styles.passwordInputs}>
            <div className={styles.passwordField}>
              <input aria-label="현재 비밀번호" type={passwordVisible.currentPassword ? "text" : "password"} autoComplete="current-password" placeholder="현재 비밀번호 입력" value={passwords.currentPassword} disabled={mutationPending} aria-invalid={Boolean(errors.currentPassword)} aria-describedby={errors.currentPassword ? "current-password-error" : undefined} onChange={(event) => onPasswordChange("currentPassword", event.target.value)} />
              <PasswordVisibilityButton label="현재 비밀번호" visible={passwordVisible.currentPassword} onClick={() => onTogglePassword("currentPassword")} disabled={mutationPending} />
            </div>
            {errors.currentPassword && <p id="current-password-error" className={styles.error} role="alert">{errors.currentPassword}</p>}
            <div className={styles.passwordField}>
              <input aria-label="새 비밀번호" type={passwordVisible.newPassword ? "text" : "password"} autoComplete="new-password" placeholder="새 비밀번호 입력" value={passwords.newPassword} disabled={mutationPending} aria-invalid={Boolean(errors.newPassword)} aria-describedby={errors.newPassword ? "new-password-error" : undefined} onChange={(event) => onPasswordChange("newPassword", event.target.value)} />
              <PasswordVisibilityButton label="새 비밀번호" visible={passwordVisible.newPassword} onClick={() => onTogglePassword("newPassword")} disabled={mutationPending} />
            </div>
            {errors.newPassword && <p id="new-password-error" className={styles.error} role="alert">{errors.newPassword}</p>}
            <div className={styles.passwordField}>
              <input
                aria-label="새 비밀번호 확인"
                type={passwordVisible.confirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="새 비밀번호 확인"
                value={passwords.confirmPassword}
                disabled={mutationPending}
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={errors.confirmPassword ? "confirm-password-error" : undefined}
                onChange={(event) => onPasswordChange("confirmPassword", event.target.value)}
              />
              <PasswordVisibilityButton label="새 비밀번호 확인" visible={passwordVisible.confirmPassword}
                onClick={() => onTogglePassword("confirmPassword")} disabled={mutationPending} />
            </div>
            {errors.confirmPassword && <p id="confirm-password-error" className={styles.error} role="alert">{errors.confirmPassword}</p>}
          </div>
          <button className={styles.secondaryButton} type="submit" disabled={mutationPending}>{changingPassword ? "변경 중" : "변경"}</button>
        </div>
      </form>
    </section>
  );
}
