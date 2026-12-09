"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import { ApiPageErrorState } from "../../components/page-error-state";
import CollaborationSpace from "./CollaborationSpace";
import ProjectLayout from "./ProjectLayout";
import ProjectMembersDialog from "./ProjectMembersDialog";
import {
  applicantsPath, getOwnedProject, getOwnedProjects, myProjectPath, MY_PROJECTS_PATH, NEW_PROJECT_PATH, projectSettingsPath,
} from "./project-api";
import styles from "./project-management.module.css";

const seoulDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const statusLabels = { active: "진행 중", completed: "완료", stopped: "중단" };
const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" });

function dateLabel(value) {
  return dateTime.format(new Date(value));
}

function Overview({ project }) {
  const settings = projectSettingsPath(project.id);
  const recruitmentStatus = project.lifecycleStatus !== "active" ||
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
                <span className={styles.status}>{statusLabels[project.lifecycleStatus]}</span>
                {Boolean(project.techStacks.length) && <span>{project.techStacks.map(({ name }) => name).join(" · ")}</span>}
                <span>생성 {dateLabel(project.createdAt)}</span>
              </div>
            </div>
            <Link className={styles.button} href={settings}>프로젝트 설정</Link>
          </div>
          <p className={`${styles.muted} ${styles.projectCopy}`}>{project.description}</p>
          {project.detailDescription && (
            <div className={styles.detailCopy}>
              <h3>{project.detailTitle || "프로젝트 상세 소개"}</h3>
              <p className={styles.projectCopy}>{project.detailDescription}</p>
            </div>
          )}
        </section>
        <section className={`${styles.panel} ${styles.recruitmentSummary}`}>
          <h2>모집 및 지원</h2>
          <p className={styles.muted}>모집 상태와 지원서를 확인하세요.</p>
          <dl className={styles.stats}>
            <div className={styles.memberStat}>
              <dt>멤버</dt>
              <dd className={styles.memberStatRow}>
                <span>
                  <span className={styles.memberCount}>
                    <strong>{project.memberCount ?? 0}</strong><span>명</span>
                    {" / "}
                    <strong>{project.recruitmentTarget ?? 0}</strong><span>명</span>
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
                {!project.recruitmentEndAt && recruitmentStatus === "모집 중" && "상시 모집"}
                {project.recruitmentEndAt && project.recruitmentStartAt && dateLabel(project.recruitmentStartAt)}
                {project.recruitmentEndAt && `${project.recruitmentStartAt ? " – " : "~ "}${dateLabel(project.recruitmentEndAt)}`}
              </dd>
            </div>
          </dl>
          <div className={styles.actions}>
            <Link className={`${styles.button} ${styles.primary}`} href={applicantsPath(project.id)}>지원자 관리 <span aria-hidden="true">→</span></Link>
            <Link className={styles.button} href={`${settings}#recruitment`}>모집 설정</Link>
          </div>
        </section>
      </div>
      <CollaborationSpace links={project.collaborationLinks} />
      <ProjectMembersDialog projectId={project.id} open={membersOpen} onOpenChange={setMembersOpen} />
    </div>
  );
}

export default function MyProjects() {
  const router = useRouter();
  const selectedId = useSearchParams().get("projectId");
  const { user } = useAuthSession();
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["owned-projects", user.id, page],
    queryFn: ({ signal }) => getOwnedProjects(page, signal),
  });
  const projects = list.data?.items ?? [];
  const onPage = projects.find(({ id }) => id === selectedId);
  const selected = useQuery({
    queryKey: ["my-project-selection", user.id, selectedId],
    queryFn: ({ signal }) => getOwnedProject(selectedId, signal),
    enabled: list.isSuccess && Boolean(selectedId && !onPage),
  });
  const selectedOwned = selected.data;
  const project = onPage || selectedOwned || projects[0];
  const options = selectedOwned && !onPage ? [selectedOwned, ...projects] : projects;

  if (list.isError) return <ApiPageErrorState error={list.error} onRetry={list.refetch} />;
  if (!onPage && selected.isError) return <ApiPageErrorState error={selected.error} onRetry={selected.refetch} />;

  function movePage(next) {
    setPage(next);
    if (selectedId) router.replace(MY_PROJECTS_PATH, { scroll: false });
  }

  return (
    <ProjectLayout title="내가 참여한 프로젝트" description="여기서 내가 참여한 프로젝트의 모든 것을 확인하세요">
      {list.isPending || (selected.isPending && selected.fetchStatus === "fetching") ? (
        <p className={styles.panel} role="status">프로젝트를 불러오고 있습니다.</p>
      ) : project ? (
        <>
          <div className={styles.selectRow}>
            <div className={styles.field}>
              <label htmlFor="owned-project">프로젝트 선택</label>
              <select
                className={styles.control}
                id="owned-project"
                value={project.id}
                onChange={(event) => router.replace(myProjectPath(event.target.value), { scroll: false })}
              >
                {options.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </div>
            <div className={styles.actions}>
              {list.data.totalPages > 1 && (
                <div className={styles.actions} aria-label="프로젝트 목록 페이지">
                  <button className={styles.button} type="button" disabled={page === 1} onClick={() => movePage(page - 1)}>이전</button>
                  <span>{page} / {list.data.totalPages}</span>
                  <button className={styles.button} type="button" disabled={page >= list.data.totalPages} onClick={() => movePage(page + 1)}>다음</button>
                </div>
              )}
              <Link className={styles.button} href={NEW_PROJECT_PATH}>프로젝트 만들기</Link>
            </div>
          </div>
          <Overview key={project.id} project={project} />
        </>
      ) : (
        <section className={`${styles.panel} ${styles.empty}`}>
          <h2>아직 만든 프로젝트가 없습니다</h2>
          <Link className={`${styles.button} ${styles.primary}`} href={NEW_PROJECT_PATH}>프로젝트 만들기</Link>
        </section>
      )}
    </ProjectLayout>
  );
}
