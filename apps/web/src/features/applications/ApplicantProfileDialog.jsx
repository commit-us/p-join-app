"use client";

import Image from "next/image";
import Dialog from "../../components/overlay/Dialog";
import profileStyles from "../../app/account/account.module.css";
import styles from "./ApplicantProfileDialog.module.css";

const statusLabels = { pending: "대기", member: "멤버", rejected: "거절", removed: "추방" };

function externalUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export default function ApplicantProfileDialog({ row, submittedAt, onClose }) {
  const { applicant, comment, status } = row;
  const repositories = (applicant.githubProjects ?? []).filter(repo => externalUrl(repo.url));
  const portfolioUrl = externalUrl(applicant.websiteUrl);

  return <Dialog open title="지원자 프로필"
    onOpenChange={onClose} width={720} className={styles.dialog}
    footer={<button className={profileStyles.secondaryButton} type="button" onClick={onClose}>닫기</button>}>
    <div className={styles.content}>
      <div className={styles.identity}>
        {applicant.profileImageUrl
          ? <Image className={styles.avatar} src={applicant.profileImageUrl} alt={`${applicant.nickname} 프로필 사진`}
            width={64} height={64} unoptimized />
          : <span className={`${styles.avatar} ${styles.initial}`} aria-hidden="true">{[...(applicant.nickname || "?")][0]}</span>}
        <div className={styles.identityText}>
          <div className={styles.nameRow}><h3>{applicant.nickname}</h3>
            <span className={styles.badge} data-status={status}>{statusLabels[status] ?? status}</span>
          </div>
          <p>지원일 <span>{submittedAt}</span></p>
        </div>
      </div>

      <section className={`${styles.card} ${styles.commentCard}`} aria-label="지원 코멘트">
        <h3>지원 코멘트</h3>
        <p className={comment ? styles.text : styles.empty}>{comment || "지원 코멘트가 없습니다."}</p>
      </section>

      <div className={styles.infoGrid}>
        <section className={styles.card} aria-label="자기소개">
          <h3>자기소개</h3>
          <p className={applicant.bio ? styles.text : styles.empty}>{applicant.bio || "등록된 자기소개가 없습니다."}</p>
        </section>
        <section className={styles.card} aria-label="기술 스택">
          <h3>기술 스택</h3>
          {applicant.techStacks?.length
            ? <ul className={styles.stacks}>{applicant.techStacks.map(stack => <li key={stack}>{stack}</li>)}</ul>
            : <p className={styles.empty}>등록된 기술 스택이 없습니다.</p>}
        </section>
      </div>

      <section className={styles.card} aria-label="GitHub 대표 프로젝트">
        <div className={styles.sectionHeading}><h3>GitHub 대표 프로젝트</h3><span>{repositories.length}개</span></div>
        {repositories.length ? <ul className={styles.repositories}>
          {repositories.map(repo => <li key={repo.url}>
            <a className={styles.repository} href={externalUrl(repo.url)} target="_blank" rel="noreferrer">
              <div className={styles.repositoryHeading}><strong>{repo.name}</strong><span aria-hidden="true">↗</span></div>
              {repo.description && <p>{repo.description}</p>}
              {repo.language && <span className={styles.language}><i aria-hidden="true" />{repo.language}</span>}
            </a>
          </li>)}
        </ul> : <p className={styles.empty}>등록된 대표 프로젝트가 없습니다.</p>}
      </section>

      <section className={styles.card} aria-label="외부 포트폴리오">
        <h3>외부 포트폴리오</h3>
        {portfolioUrl ? <a className={styles.portfolio} href={portfolioUrl} target="_blank" rel="noreferrer">
          <span><strong>포트폴리오 보기</strong><small>{portfolioUrl}</small></span><span aria-hidden="true">↗</span>
        </a> : <p className={styles.empty}>등록된 외부 포트폴리오가 없습니다.</p>}
      </section>
    </div>
  </Dialog>;
}
