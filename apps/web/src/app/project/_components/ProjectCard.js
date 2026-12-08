import Image from "next/image";
import Link from "next/link";
import { formatUpdatedAgo } from "../../../lib/format-updated-ago";
import styles from "./ProjectCard.module.css";

const likeCountFormat = new Intl.NumberFormat("ko-KR");

function ProjectTechnology({ officialLogoUrl, name }) {
  return (
    <li className={styles.technology}>
      {officialLogoUrl && <Image src={officialLogoUrl} width={18} height={18} alt="" unoptimized />}
      {name}
    </li>
  );
}

const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

export default function ProjectCard({ project, onReaction, pending, motion }) {
  const { id, title, description, lifecycleStatus, recruitmentEndAt, owner, updatedAt,
    likeCount, isLiked: liked, isBookmarked: bookmarked, techStacks } = project;
  const now = new Date();
  const today = dateFormat.format(now);
  const remaining = recruitmentEndAt
    ? (Date.parse(recruitmentEndAt) - Date.parse(today)) / 86_400_000
    : null;
  const open = lifecycleStatus === "active" && (remaining === null || remaining >= 0);
  const status = open ? (remaining === null ? "상시 모집" : "모집 중") : "마감";
  const deadline = open && remaining !== null ? `D-${remaining}` : null;
  const statusClass = open ? styles.open : styles.closed;
  const formattedLikeCount = likeCountFormat.format(likeCount);

  return (
    <article className={styles.card}>
      <div className={styles.statusLine}>
        <span className={statusClass}>{status}</span>
        {deadline && <span>· {deadline}</span>}
      </div>
      <h2><Link href={`/project/${id}`}>{title}</Link></h2>
      <p className={styles.description}>{description}</p>

      <ul className={styles.technologies} aria-label="기술 스택">
        {techStacks.map(technology => <ProjectTechnology key={technology.techStackId} {...technology} />)}
      </ul>

      <div className={styles.footer}>
        <p className={styles.metadata}>{owner?.nickname ?? "작성자 정보 없음"} · 업데이트 {formatUpdatedAgo(updatedAt, now)}</p>
        <div className={styles.reactions}>
          <button
            type="button"
            className={styles.like}
            aria-label={`좋아요 ${formattedLikeCount}개`}
            aria-pressed={liked}
            disabled={pending}
            onClick={event => onReaction("like", event.currentTarget)}
          >
            <span key={motion?.reaction === "like" ? motion.sequence : "idle"}
              className={styles.reactionIcon} data-motion={motion?.reaction === "like" ? motion.name : undefined}>
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
            </svg>
            </span>
            {formattedLikeCount}개
          </button>
          <button type="button" className={styles.bookmark} aria-label="북마크" aria-pressed={bookmarked} disabled={pending} onClick={event => onReaction("bookmark", event.currentTarget)}>
            <span key={motion?.reaction === "bookmark" ? motion.sequence : "idle"}
              className={styles.reactionIcon} data-motion={motion?.reaction === "bookmark" ? motion.name : undefined}>
              <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 3h14v18l-7-4-7 4V3Z" />
            </svg>
            </span>
          </button>
        </div>
      </div>
    </article>
  );
}
