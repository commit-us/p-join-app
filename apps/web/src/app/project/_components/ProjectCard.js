import Image from "next/image";
import Link from "next/link";
import { formatUpdatedAgo } from "../../../lib/format-updated-ago";
import ProjectDescriptionExcerpt from "../../../features/projects/ProjectDescriptionExcerpt";
import ReactionIcon from "./ReactionIcon";
import styles from "./ProjectCard.module.css";

const VISIBLE_TECH_STACK_LIMIT = 2;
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
  const { id, title, description, lifecycleStatus, recruitmentEndAt, recruitmentClosedAt, owner, updatedAt,
    likeCount, isLiked: liked, isBookmarked: bookmarked, techStacks } = project;
  const hiddenTechStackCount = techStacks.length - VISIBLE_TECH_STACK_LIMIT;
  const now = new Date();
  const today = dateFormat.format(now);
  const remaining = recruitmentEndAt
    ? (Date.parse(recruitmentEndAt) - Date.parse(today)) / 86_400_000
    : null;
  const open = lifecycleStatus === "active" && !recruitmentClosedAt && (remaining === null || remaining >= 0);
  const status = open
    ? (remaining === null ? "상시 모집" : "모집 중")
    : "모집 마감";
  const deadline = open && remaining !== null
    ? (remaining === 0 ? "오늘 마감" : `D-${remaining}`)
    : null;
  const statusClass = open ? styles.open : styles.closed;
  const formattedLikeCount = likeCountFormat.format(likeCount);

  return (
    <article className={styles.card}>
      <div className={styles.statusLine}>
        <span className={statusClass}>{status}</span>
        {deadline && <span>· {deadline}</span>}
      </div>
      <h2><Link href={`/project/${id}`} title={title}>{title}</Link></h2>
      <ProjectDescriptionExcerpt className={styles.description}>{description}</ProjectDescriptionExcerpt>

      <ul className={styles.technologies} aria-label="기술 스택">
        {techStacks.slice(0, VISIBLE_TECH_STACK_LIMIT).map(technology => (
          <ProjectTechnology key={technology.techStackId} {...technology} />
        ))}
        {hiddenTechStackCount > 0 && (
          <li className={styles.extraTechnologies} aria-label={`추가 기술 스택 ${hiddenTechStackCount}개`}>
            +{hiddenTechStackCount}
          </li>
        )}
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
            <ReactionIcon kind="like" active={liked} motion={motion} />
            {formattedLikeCount}개
          </button>
          <button type="button" className={styles.bookmark} aria-label="북마크" aria-pressed={bookmarked} disabled={pending} onClick={event => onReaction("bookmark", event.currentTarget)}>
            <ReactionIcon kind="bookmark" active={bookmarked} motion={motion} />
          </button>
        </div>
      </div>
    </article>
  );
}
