import Image from "next/image";
import { notFound } from "next/navigation";
import ProjectDescription from "../../../features/projects/ProjectDescription";
import { getPublicProject } from "../../../features/projects/public-project";
import ApplyDialog from "./_components/ApplyDialog";
import OwnerProfile from "./_components/OwnerProfile";
import ProjectLinkCopy from "./_components/ProjectLinkCopy";
import ProjectReactionState from "./_components/ProjectReactionState";
import styles from "./ProjectDetail.module.css";

const PROJECT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SEOUL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getRecruitment({ lifecycleStatus, recruitmentEndAt, recruitmentClosedAt, currentRecruitmentCount, recruitmentTarget }) {
  const capacityReached = Number.isFinite(recruitmentTarget) && Number.isFinite(currentRecruitmentCount) &&
    currentRecruitmentCount >= recruitmentTarget;
  if (lifecycleStatus === "completed" || lifecycleStatus === "stopped" || recruitmentClosedAt || capacityReached) {
    return { label: "모집 마감", blockedReason: "closed" };
  }
  if (!recruitmentEndAt) return { label: "상시 모집" };

  const parts = Object.fromEntries(SEOUL_DATE.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const daysLeft = (Date.parse(recruitmentEndAt) - Date.parse(today)) / 86_400_000;

  if (daysLeft < 0) {
    return { label: "모집 마감", blockedReason: "closed" };
  }
  return { label: daysLeft === 0 ? "모집 중 · 오늘 마감" : `모집 중 · D-${daysLeft}` };
}

export default async function Page({ params }) {
  const { id } = await params;
  if (!PROJECT_ID.test(id)) notFound();

  const project = await getPublicProject(id);
  if (!project) notFound();

  const {
    owner, projectStartAt, projectEndAt, recruitmentEndAt, techStacks, currentRecruitmentCount, recruitmentTarget,
  } = project;
  const recruitment = getRecruitment(project);

  return (
    <main className={styles.layout}>
      <article className={styles.project} aria-labelledby="project-title">
        <header className={styles.overview}>
          <div className={styles.overviewInfo}>
            <h1 className={styles.title} id="project-title">{project.title}</h1>
            <div className={styles.badges}>
              <span
                className={recruitment.blockedReason ? `${styles.recruitmentBadge} ${styles.recruitmentBadgeMuted}` : styles.recruitmentBadge}
                title={recruitmentEndAt ? `모집 마감일 ${recruitmentEndAt}` : "모집 마감일 없음"}
              >
                {recruitment.label}
              </span>
            </div>
            <dl className={styles.projectMetadata}>
              <dt>
                <Image src="/ic-calendar.svg" width={18} height={18} alt="" unoptimized />
                프로젝트 기간
              </dt>
              <dd>
                {!projectStartAt && !projectEndAt && "등록된 프로젝트 기간이 없습니다"}
                {projectStartAt && (
                  <>
                    {!projectEndAt && "시작일 "}
                    <time dateTime={projectStartAt}>{projectStartAt}</time>
                  </>
                )}
                {projectEndAt && (
                  <>
                    {projectStartAt ? " ~ " : "종료일 "}
                    <time dateTime={projectEndAt}>{projectEndAt}</time>
                  </>
                )}
              </dd>
              <dt>
                <Image src="/ic-users.svg" width={18} height={18} alt="" unoptimized />
                모집 인원
              </dt>
              <dd title="모집자를 포함한 인원입니다.">
                {currentRecruitmentCount} / {recruitmentTarget ?? "-"} 명
              </dd>
            </dl>
          </div>

          <div className={styles.reactions}>
            <ProjectReactionState key={project.id} projectId={project.id} likeCount={project.likeCount} />
            <ProjectLinkCopy projectId={project.id} />
          </div>
        </header>

        <section className={styles.projectSection} aria-labelledby="project-introduction">
          <h2 id="project-introduction">프로젝트 소개</h2>
          <ProjectDescription className={styles.projectCopy}>
            {project.detailDescription ?? project.description}
          </ProjectDescription>
        </section>

        <section className={styles.projectSection} aria-labelledby="project-tech-stacks">
          <h2 id="project-tech-stacks">기술 스택</h2>
          {techStacks.length > 0 ? (
            <ul className={styles.badges}>
              {techStacks.map(({ techStackId, name, officialLogoUrl }) => (
                <li className={styles.stackBadge} key={techStackId}>
                  {officialLogoUrl && <Image src={officialLogoUrl} width={18} height={18} alt="" unoptimized />}
                  {name}
                </li>
              ))}
            </ul>
          ) : (
            <p>등록된 기술 스택이 없습니다</p>
          )}
        </section>
      </article>

      <aside className={styles.ownerPanel} aria-label="프로젝트 모집자와 지원">
        <OwnerProfile owner={owner} projectId={project.id} />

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
