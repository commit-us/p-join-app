import Image from "next/image";
import styles from "../ProjectDetail.module.css";

function ProfileAvatar({ avatarUrl, nickname }) {
  if (avatarUrl) {
    return <Image className={styles.avatar} src={avatarUrl} width={56} height={56} alt="" unoptimized />;
  }
  return <span className={styles.avatar} aria-hidden="true">{[...(nickname ?? "")][0] ?? "?"}</span>;
}

export default function OwnerProfile({ owner }) {
  const websiteUrl = owner?.websiteUrl;
  const portfolioUrl = typeof websiteUrl === "string" ? URL.parse(websiteUrl) : null;
  const hasPortfolio = portfolioUrl && ["http:", "https:"].includes(portfolioUrl.protocol)
    && !portfolioUrl.username && !portfolioUrl.password;

  return (
    <>
      <div className={styles.ownerInfo}>
        <p className={styles.ownerLabel} lang="en">PROJECT OWNER</p>
        <div className={styles.ownerIdentity}>
          <ProfileAvatar avatarUrl={owner?.avatarUrl} nickname={owner?.nickname} />
          <p className={styles.ownerName}>{owner?.nickname ?? "모집자 정보 없음"}</p>
          {owner?.userId && (
            <button
              className={styles.ownerChatButton}
              type="button"
              aria-label="모집자와 채팅"
              title="모집자와 채팅"
              disabled
            >
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  d="M21 11.5c0 4.14-3.81 7.5-8.5 7.5-1.15 0-2.24-.2-3.24-.56L5 20l1.25-3.12C4.85 15.54 4 13.61 4 11.5 4 7.36 7.81 4 12.5 4S21 7.36 21 11.5Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>
      </div>
      <div className={styles.ownerDetails}>
        <section className={styles.profileField}>
          <h2 className={styles.ownerLabel}>소개</h2>
          <p className={styles.profileBio}>{owner?.bio?.trim() ? owner.bio : "소개가 없습니다"}</p>
        </section>
        <section className={styles.profileField}>
          <h2 className={styles.ownerLabel}>포트폴리오</h2>
          {hasPortfolio ? (
            <a className={styles.profileLink} href={portfolioUrl.href} target="_blank" rel="noreferrer">
              {websiteUrl}
            </a>
          ) : (
            <p className={styles.profileBio}>포트폴리오가 없습니다</p>
          )}
        </section>
      </div>
    </>
  );
}
