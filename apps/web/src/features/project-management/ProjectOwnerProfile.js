import Image from "next/image";
import { avatarImageSrc } from "../../lib/profile/avatar-url.js";
import styles from "./project-management.module.css";

export default function ProjectOwnerProfile({ profile, roleLabel = "프로젝트 소유자", children }) {
  return (
    <article className={styles.memberProfile}>
      <div className={styles.memberProfileHeader}>
        {profile.avatarUrl ? (
          <Image className={styles.memberAvatar} src={avatarImageSrc(profile.avatarUrl)} width={44} height={44} alt="" unoptimized />
        ) : (
          <span className={styles.memberAvatar} aria-hidden="true">{[...(profile.nickname ?? "")][0] ?? "P"}</span>
        )}
        <div>
          <h3>{profile.nickname}</h3>
          <p className={styles.muted}>{roleLabel}</p>
        </div>
      </div>
      {profile.bio && <p className={styles.memberBio}>{profile.bio}</p>}
      {profile.websiteUrl && (
        <a className={styles.profileLink} href={profile.websiteUrl} target="_blank" rel="noreferrer">
          포트폴리오 열기 <span aria-hidden="true">↗</span>
        </a>
      )}
      {profile.githubUrl && (
        <a className={styles.profileLink} href={profile.githubUrl} target="_blank" rel="noreferrer">
          GitHub 프로필 열기 <span aria-hidden="true">↗</span>
        </a>
      )}
      {profile.featuredRepositories?.length > 0 && (
        <section aria-label="대표 프로젝트">
          <h4>대표 프로젝트</h4>
          <ul className={styles.featuredRepositories}>
            {profile.featuredRepositories.map((repo) => (
              <li key={repo.url}>
                <a className={styles.profileLink} href={repo.url} target="_blank" rel="noreferrer">{repo.name}</a>
                {repo.description && <p>{repo.description}</p>}
                {repo.language && <small>{repo.language}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {children}
    </article>
  );
}
