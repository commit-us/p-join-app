"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import { ApiPageErrorState } from "../../components/page-error-state";
import SelectDropdown from "../../components/dropdown/SelectDropdown";
import ProjectDescription from "../projects/ProjectDescription";
import CollaborationSpace from "./CollaborationSpace";
import ProjectLayout from "./ProjectLayout";
import ProjectMembersDialog from "./ProjectMembersDialog";
import {
  applicantsPath, getProjectOverview, myProjectPath, NEW_PROJECT_PATH, participatingProjectsQuery, projectSettingsPath,
} from "./project-api";
import styles from "./project-management.module.css";

const seoulDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" });

function dateLabel(value) {
  return dateTime.format(new Date(value));
}

function Overview({ project, viewerId }) {
  const isOwner = project.isOwner;
  const recruitmentStatus = project.lifecycleStatus !== "active" || project.recruitmentClosedAt ||
    (project.recruitmentEndAt && project.recruitmentEndAt < seoulDate.format(new Date())) ? "마감" : "모집 중";
  const [membersOpen, setMembersOpen] = useState(false);
  return (
    <div className={styles.overviewGrid}>
      <div className={styles.overviewMain}>
        <section className={`${styles.panel} ${styles.overviewSummary}`}>
          <div className={styles.summaryHeader}>
            <div>
              <h2>{project.title}</h2>
              <div className={styles.metadata}>
                {Boolean(project.techStacks.length) && <span>{project.techStacks.map(({ name }) => name).join(" · ")}</span>}
                <span>생성 {dateLabel(project.createdAt)}</span>
              </div>
            </div>
          </div>
          <ProjectDescription className={`${styles.muted} ${styles.projectCopy}`}>{project.description}</ProjectDescription>
          {project.detailDescription && (
            <div className={styles.detailCopy}>
              <h3>{project.detailTitle || "프로젝트 상세 소개"}</h3>
              <ProjectDescription className={styles.projectCopy}>{project.detailDescription}</ProjectDescription>
            </div>
          )}
        </section>
      </div>
      <div className={styles.overviewAside}>
        <section className={`${styles.panel} ${styles.recruitmentSummary}`}>
          <div className={styles.summaryHeader}>
            <h2>모집 및 지원</h2>
            {isOwner && <Link className={`${styles.button} ${styles.primary} ${styles.applicantManage}`} href={applicantsPath(project.id)}>지원자 관리 <span aria-hidden="true">→</span></Link>}
          </div>
          <p className={styles.muted}>{isOwner ? "모집 상태와 지원서를 확인하세요." : "모집 상태와 팀 구성원을 확인하세요."}</p>
          <dl className={styles.stats}>
            <div className={styles.memberStat}>
              <dt>멤버</dt>
              <dd className={styles.memberStatRow}>
                <span>
                  <span className={styles.memberCount}>
                    <strong>{project.memberCount ?? 0}</strong><span>명</span>
                    {" / "}
                    <strong>{project.recruitmentTarget ?? "n"}</strong><span>명</span>
                  </span>
                  <small>현재 모집 인원 / 모집 예정 인원</small>
                </span>
                <button
                  className={styles.button}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setMembersOpen(true)}
                >
                  멤버 보기
                </button>
              </dd>
            </div>
            <div>
              <dt>모집 기간 <span className={styles.status}>{recruitmentStatus}</span></dt>
              <dd>
                {project.recruitmentClosedAt
                  ? `${dateLabel(project.recruitmentClosedAt)} 마감`
                  : project.recruitmentEndAt
                    ? `~ ${dateLabel(project.recruitmentEndAt)}`
                    : recruitmentStatus === "모집 중" && "상시 모집"}
              </dd>
            </div>
          </dl>
        </section>
        <CollaborationSpace links={project.collaborationLinks} />
      </div>
      <ProjectMembersDialog projectId={project.id} viewerId={viewerId} open={membersOpen} onOpenChange={setMembersOpen} />
    </div>
  );
}

export default function MyProjects() {
  const router = useRouter();
  const selectedId = useSearchParams().get("projectId");
  const { user } = useAuthSession();
  const list = useInfiniteQuery(participatingProjectsQuery(user.id, { includeOwned: true }));
  const projects = list.data?.pages.flatMap(({ items }) => items) ?? [];
  const projectId = selectedId || projects[0]?.projectId;
  const selected = useQuery({
    queryKey: ["my-project-selection", user.id, projectId],
    queryFn: ({ signal }) => getProjectOverview(projectId, signal),
    enabled: Boolean(projectId),
    staleTime: 0,
  });
  const project = selected.data;
  const options = project && !projects.some(({ projectId: id }) => id === project.id)
    ? [{ projectId: project.id, title: project.title }, ...projects]
    : projects;

  if (selected.isError) return <ApiPageErrorState error={selected.error} onRetry={selected.refetch} />;
  if (list.isError && !list.data && !projectId) return <ApiPageErrorState error={list.error} onRetry={list.refetch} />;

  return (
    <ProjectLayout title="내가 참여한 프로젝트" description="여기서 내가 참여한 프로젝트의 모든 것을 확인하세요">
      {(list.isPending && !projectId) || (projectId && selected.isPending) ? (
        <p className={styles.panel} role="status">프로젝트를 불러오고 있습니다.</p>
      ) : project ? (
        <>
          <div className={styles.selectRow}>
            <div className={styles.field}>
              <label htmlFor="participating-project">프로젝트 선택</label>
              <SelectDropdown
                id="participating-project"
                label="프로젝트 선택"
                value={project.id}
                options={options.map((item) => ({ value: item.projectId, label: item.title }))}
                onChange={(value) => router.replace(myProjectPath(value), { scroll: false })}
              />
            </div>
            <div className={styles.actions}>
              {list.hasNextPage && (
                <button className={styles.button} type="button" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  {list.isFetchNextPageError ? "목록 다시 시도" : list.isFetchingNextPage ? "불러오는 중…" : "프로젝트 더 보기"}
                </button>
              )}
              {project.isOwner && (
                <Link className={styles.projectSettingsIcon} href={projectSettingsPath(project.id)} aria-label="프로젝트 설정" title="프로젝트 설정">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 3 .6 2.1a7 7 0 0 1 4.8 0L15 3l3 1.7-.7 2.1a7 7 0 0 1 2.4 4.2l2.1.5v3l-2.1.5a7 7 0 0 1-2.4 4.2l.7 2.1-3 1.7-.6-2.1a7 7 0 0 1-4.8 0L9 23l-3-1.7.7-2.1a7 7 0 0 1-2.4-4.2l-2.1-.5v-3l2.1-.5a7 7 0 0 1 2.4-4.2L6 4.7Z" transform="translate(1.1 .2) scale(.9)" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </Link>
              )}
              <Link className={styles.projectRegister} href={NEW_PROJECT_PATH}>프로젝트 등록 <span aria-hidden="true">+</span></Link>
            </div>
          </div>
          <Overview key={project.id} project={project} viewerId={user.id} />
        </>
      ) : (
        <section className={`${styles.panel} ${styles.empty}`}>
          <h2>참여 중인 프로젝트가 없습니다</h2>
          <Link className={styles.projectRegister} href={NEW_PROJECT_PATH}>프로젝트 등록 <span aria-hidden="true">+</span></Link>
        </section>
      )}
    </ProjectLayout>
  );
}
