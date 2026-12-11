import Image from "next/image";
import { avatarImageSrc } from "../../lib/profile/avatar-url.js";
import { textLength } from "@pjoin/auth-contract";
import { MAX_BIO_LENGTH, profileInitial } from "./account-validation";
import styles from "./account.module.css";

export default function ProfileDetailsForm({
  displayedAvatar,
  disabled,
  errors,
  fileInput,
  onAvatarClick,
  onAvatarSelect,
  onFieldChange,
  onSubmit,
  values,
}) {
  return (
    <form id="profile-form" className={styles.profileDetailsForm} onSubmit={onSubmit} aria-busy={disabled} noValidate>
      <button type="submit" hidden disabled={disabled}>프로필 저장</button>
      <section className={`${styles.card} ${styles.profileCard}`} aria-labelledby="profile-info-title">
        <h2 id="profile-info-title" className={styles.srOnly}>프로필 정보</h2>
        <div className={styles.avatarColumn}>
          <button className={styles.avatarButton} type="button" onClick={onAvatarClick} aria-label="프로필 사진 변경" disabled={disabled}>
            {displayedAvatar
              ? <Image src={avatarImageSrc(displayedAvatar)} width={144} height={144} unoptimized alt="현재 프로필 사진 미리보기" />
              : <span>{profileInitial(values.nickname) || "P"}</span>}
            <span className={styles.camera} aria-hidden="true">
              <Image src="/profile-camera.svg" width={16} height={16} alt="" />
            </span>
          </button>
          <input ref={fileInput} className={styles.srOnly} type="file" accept="image/png,image/jpeg" onChange={onAvatarSelect} disabled={disabled} />
          <p className={styles.avatarHelp}>사진을 클릭해 변경<br />PNG/JPG · 최대 5MB</p>
          {errors.avatar && <p className={styles.error} role="alert">{errors.avatar}</p>}
        </div>
        <div className={styles.profileFields}>
          <label htmlFor="nickname">닉네임</label>
          <input id="nickname" name="nickname" value={values.nickname} disabled={disabled} aria-invalid={Boolean(errors.nickname)} aria-describedby={errors.nickname ? "nickname-error" : undefined} onChange={(event) => onFieldChange("nickname", event.target.value)} />
          {errors.nickname && <p id="nickname-error" className={styles.error} role="alert">{errors.nickname}</p>}
          <label htmlFor="bio">소개글</label>
          <textarea id="bio" name="bio" value={values.bio} disabled={disabled} aria-invalid={Boolean(errors.bio)} aria-describedby={errors.bio ? "bio-error" : "bio-count"} onChange={(event) => onFieldChange("bio", event.target.value)} />
          <span id="bio-count" className={styles.count}>{textLength(values.bio)}/{MAX_BIO_LENGTH}</span>
          {errors.bio && <p id="bio-error" className={styles.error} role="alert">{errors.bio}</p>}
        </div>
      </section>
    </form>
  );
}
