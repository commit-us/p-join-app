import Image from "next/image";
import { notFound } from "next/navigation";
import { getPublicProject } from "../../../features/projects/public-project";
import ApplyDialog from "./_components/ApplyDialog";
import OwnerProfile from "./_components/OwnerProfile";
import styles from "./ProjectDetail.module.css";

const PROJECT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SEOUL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getRecruitment({ lifecycleStatus, recruitmentEndAt }) {
  if (lifecycleStatus === "completed") {
    return { label: "프로젝트 완료", blockedReason: "완료된 프로젝트에는 지원할 수 없습니다." };
  }
  if (lifecycleStatus === "stopped") {
    return { label: "프로젝트 중단", blockedReason: "중단된 프로젝트에는 지원할 수 없습니다." };
  }
  if (!recruitmentEndAt) return { label: "상시 모집" };

  const parts = Object.fromEntries(SEOUL_DATE.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const daysLeft = (Date.parse(recruitmentEndAt) - Date.parse(today)) / 86_400_000;

  if (daysLeft < 0) {
    return { label: "모집 마감", blockedReason: "모집이 마감된 프로젝트입니다." };
  }
  return { label: daysLeft === 0 ? "모집 중 · 오늘 마감" : `모집 중 · D-${daysLeft}` };
}

export default async function Page({ params }) {
  const { id } = await params;
  if (!PROJECT_ID.test(id)) notFound();

  const project = await getPublicProject(id);
  if (!project) notFound();

  const { owner, projectStartAt, projectEndAt, recruitmentEndAt } = project;
  const recruitment = getRecruitment(project);

  return (
    <main className={styles.layout}>
      <article className={styles.project} aria-labelledby="project-title">
        <header className={styles.overview}>
          <h1 className={styles.title} id="project-title">{project.title}</h1>
          {project.detailDescription && <p className={styles.summary}>{project.description}</p>}
          <div className={styles.badges}>
            <span className={styles.recruitmentBadge}>{recruitment.label}</span>
            {project.techStacks.map(({ techStackId, name }) => (
              <span className={styles.stackBadge} key={techStackId}>{name}</span>
            ))}
          </div>
          <dl className={styles.projectFormat}>
            <dt>
              <Image src="/ic-calendar.svg" width={24} height={24} alt="" unoptimized />
              프로젝트 방식
            </dt>
            <dd>
              진행 방식 정보 없음
              {projectStartAt && projectEndAt && (
                <>
                  {" · 기간 "}<time dateTime={projectStartAt}>{projectStartAt}</time>
                  {" ~ "}<time dateTime={projectEndAt}>{projectEndAt}</time>
                </>
              )}
              {projectStartAt && !projectEndAt && (
                <>{" · 시작일 "}<time dateTime={projectStartAt}>{projectStartAt}</time></>
              )}
              {!projectStartAt && projectEndAt && (
                <>{" · 종료일 "}<time dateTime={projectEndAt}>{projectEndAt}</time></>
              )}
            </dd>
            {recruitmentEndAt && (
              <>
                <dt className={styles.deadlineLabel}>모집 마감일</dt>
                <dd><time dateTime={recruitmentEndAt}>{recruitmentEndAt}</time></dd>
              </>
            )}
          </dl>
        </header>

        <section className={styles.introduction} aria-labelledby="project-introduction">
          <h2 id="project-introduction">{project.detailTitle || "프로젝트 소개"}</h2>
          <p>{project.detailDescription || project.description}</p>
        </section>
      </article>

      <aside className={styles.ownerPanel} aria-label="프로젝트 모집자와 지원">
        <div className={styles.ownerInfo}>
          <p className={styles.ownerLabel} lang="en">PROJECT OWNER</p>
          <OwnerProfile key={owner?.userId} owner={owner} />
        </div>

        {owner?.bio && (
          <div className={styles.ownerIntro}>
            <p className={styles.ownerLabel}>소개</p>
            <p>{owner.bio}</p>
          </div>
        )}

        {owner?.githubUrl && (
          <a className={styles.profileLink} href={owner.githubUrl} target="_blank" rel="noreferrer">
            GitHub 프로필 열기 <span aria-hidden="true">↗</span>
          </a>
        )}

        {owner?.featuredRepositories?.length > 0 && (
          <section className={styles.ownerIntro} aria-label="대표 프로젝트">
            <p className={styles.ownerLabel}>대표 프로젝트</p>
            <ul>
              {owner.featuredRepositories.map((repository) => (
                <li key={repository.url}>
                  <a className={styles.profileLink} href={repository.url} target="_blank" rel="noreferrer">
                    {repository.name}
                  </a>
                  {repository.description && <p>{repository.description}</p>}
                  {repository.language && <small>{repository.language}</small>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className={styles.reactions}>
          <button className={styles.reactionButton} type="button" disabled>
            <Image src="/ic-heart-outline.svg" width={24} height={24} alt="" unoptimized />
            좋아요 · {project.likeCount.toLocaleString("ko-KR")}
          </button>
          <button className={styles.reactionButton} type="button" disabled>
            <Image src="/ic-bookmark-outline.svg" width={24} height={24} alt="" unoptimized />
            북마크
          </button>
        </div>

        <ApplyDialog
          key={project.id}
          projectId={project.id}
          projectTitle={project.title}
          ownerId={owner?.userId}
          recruitmentBlockedReason={recruitment.blockedReason}
        />
      </aside>
    </main>
  );
}
