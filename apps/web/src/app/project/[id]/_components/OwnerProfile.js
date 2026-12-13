import Image from "next/image";
import OpenChatButton from "../../../../features/chat/open-chat-button.jsx";
import styles from "../ProjectDetail.module.css";

function ProfileAvatar({ avatarUrl, nickname }) {
  if (avatarUrl) {
    return <Image className={styles.avatar} src={avatarUrl} width={56} height={56} alt="" unoptimized />;
  }
  return <span className={styles.avatar} aria-hidden="true">{[...(nickname ?? "")][0] ?? "?"}</span>;
}

export default function OwnerProfile({ owner, projectId }) {
  const featuredRepositories = owner?.featuredRepositories ?? [];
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
            <OpenChatButton
              className={styles.ownerChatButton}
              label="모집자와 채팅"
              projectId={projectId}
              participantId={owner.userId}
            >
              <Image src="/ic-chat-outline.svg" width={24} height={24} alt="" unoptimized />
            </OpenChatButton>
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
        <section className={styles.profileField}>
          <h2 className={styles.ownerLabel}>GitHub 대표 프로젝트</h2>
          {featuredRepositories.length > 0 ? (
            <ul className={styles.featuredRepositories}>
              {featuredRepositories.map(({ name, url }) => (
                <li key={url}>
                  <a className={styles.featuredRepositoryLink} href={url} target="_blank" rel="noreferrer">
                    <Image src="/tech-stacks/GitHub.png" width={16} height={16} alt="" unoptimized />
                    <span>{name}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.profileBio}>대표 프로젝트가 없습니다</p>
          )}
        </section>
      </div>
    </>
  );
}
