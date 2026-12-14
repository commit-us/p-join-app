"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import Dialog from "../../components/overlay/Dialog";
import { ApiPageErrorState } from "../../components/page-error-state";
import styles from "./ProjectWorkspace.module.css";
import { getWorkspace, getWorkspaceActivities, getWorkspaceMember, saveWorkspaceGoals, workspaceKey } from "./workspace-api";

const lifecycle = { active: "진행 중", completed: "완료", stopped: "중단" };
const activityLabels = { pending: "지원이 접수되었습니다.", approved: "지원이 승인되었습니다.",
  rejected: "지원이 거절되었습니다.", cancelled: "지원이 취소되었습니다." };
const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" });

function MemberDetails({ projectId, member, userId, onClose }) {
  const query = useQuery({ queryKey: [...workspaceKey(userId, projectId), "member", member.userId],
    queryFn: ({ signal }) => getWorkspaceMember(projectId, member.userId, signal), gcTime: 0, retry: false });
  const detail = query.data;
  return <Dialog open onOpenChange={onClose} title={member.nickname} width={520}>
    {query.isPending && <p role="status">팀원 정보를 불러오는 중입니다.</p>}
    {query.isError && <><p role="alert">{query.error.message}</p><button type="button" onClick={() => query.refetch()}>다시 시도</button></>}
    {detail && <div className={styles.stack}>
      {detail.profileImageUrl && <Image className={styles.photo} src={detail.profileImageUrl} width={72} height={72} alt="" unoptimized />}
      <p>{detail.role === "OWNER" ? "소유자" : "멤버"} · {dateFormat.format(new Date(detail.joinedAt))} 참여</p>
      <p className={styles.comment}>{detail.bio || "등록된 소개가 없습니다."}</p>
      {detail.websiteUrl && <a href={detail.websiteUrl} target="_blank" rel="noreferrer">웹사이트</a>}
      <p>{detail.latestActivity ? `${dateFormat.format(new Date(detail.latestActivity.at))} 주간 목표 수정` : "표시할 최근 활동이 없습니다."}</p>
    </div>}
  </Dialog>;
}

function WeeklyGoals({ weeklyGoal, isOwner, onSave }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(draft.split("\n").map(line => line.trim()).filter(Boolean));
      setDraft(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return <section className={styles.card} aria-labelledby="weekly-goals-heading">
    <h2 id="weekly-goals-heading">주간 목표</h2>
    {draft === null ? <>
      {weeklyGoal.items.length ? <ol className={styles.goals}>{weeklyGoal.items.map((item, index) => <li key={`${index}:${item}`}>{item}</li>)}</ol>
        : <p>이번 주에 등록된 목표가 없습니다.</p>}
      {isOwner && <button type="button" onClick={() => setDraft(weeklyGoal.items.join("\n"))}>목표 편집</button>}
    </> : <form className={styles.stack} onSubmit={save}>
      <label className={styles.stack}>이번 주 목표 <textarea rows={4} value={draft}
        onChange={event => setDraft(event.target.value)} disabled={saving} placeholder="한 줄에 목표 하나를 입력해 주세요." /></label>
      {error && <p role="alert">{error}</p>}
      <div className={styles.row}>
        <button type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>취소</button>
        <button type="submit" disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
      </div>
    </form>}
  </section>;
}

function RecentActivity({ latestActivity, cursor, projectId }) {
  const [extra, setExtra] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const items = [...latestActivity, ...(extra?.items ?? [])];
  const next = extra ? extra.nextCursor : cursor;

  async function loadMore() {
    if (!next || loading) return;
    setLoading(true);
    setError("");
    try {
      const data = await getWorkspaceActivities(projectId, next);
      setExtra(current => ({ items: [...(current?.items ?? []), ...data.items], nextCursor: data.nextCursor }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
    }
  }

  return <section className={styles.card} aria-labelledby="project-activity-heading">
    <h2 id="project-activity-heading">최근 활동</h2>
    {items.length ? <ul className={styles.list}>{items.map(item => <li key={`${item.type}:${item.id}`} className={styles.row}>
      <span>{item.type === "goal" ? "주간 목표가 수정되었습니다." : activityLabels[item.status]}</span>
      <time className={styles.muted} dateTime={item.at}>{dateFormat.format(new Date(item.at))}</time>
    </li>)}</ul> : <p>표시할 최근 활동이 없습니다.</p>}
    {error && <p role="alert">{error}</p>}
    {next && <button type="button" disabled={loading} onClick={loadMore}>{loading ? "불러오는 중…" : "활동 더 보기"}</button>}
  </section>;
}

export default function WorkspaceDashboard({ projectId }) {
  const { user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const key = workspaceKey(userId, projectId);
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(null);
  const query = useQuery({ queryKey: key, enabled: Boolean(userId), gcTime: 0, retry: false,
    queryFn: ({ signal }) => getWorkspace(projectId, signal) });
  if (query.isError) return <ApiPageErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data) return <main className={styles.workspace}><p role="status">프로젝트를 불러오는 중입니다.</p></main>;
  const { project, weeklyGoal, latestActivity, members, meta } = query.data;

  return <main className={styles.workspace}>
    <header className={styles.pageHeading}>
      <h1>프로젝트 대시보드</h1>
      <p>{project.title}의 목표, 최근 활동과 팀원을 확인하세요.</p>
    </header>
    <section className={styles.card} aria-labelledby="project-overview-heading">
      <div className={styles.cardHeading}>
        <h2 id="project-overview-heading">{project.title}</h2>
        <div className={styles.row}>
          <Link className={styles.button} href={`/project/${projectId}/settings`}>멤버 설정</Link>
          {meta.isOwner && <Link className={styles.button} href={`/admin/applicants/${projectId}`}>지원자 관리</Link>}
        </div>
      </div>
      <p className={styles.muted}>{lifecycle[project.lifecycleStatus]} · 멤버 {meta.memberCount}명</p>
      <p className={styles.comment}>{project.description}</p>
      {(project.projectStartAt || project.projectEndAt) && <p className={styles.muted}>{project.projectStartAt ?? "시작일 미정"} ~ {project.projectEndAt ?? "종료일 미정"}</p>}
    </section>
    <div className={styles.grid}>
      <div className={styles.stack}>
        <WeeklyGoals weeklyGoal={weeklyGoal} isOwner={meta.isOwner} onSave={async items => {
          await saveWorkspaceGoals(projectId, items);
          await queryClient.invalidateQueries({ queryKey: key });
        }} />
        <RecentActivity key={latestActivity.map(item => `${item.id}:${item.at}`).join("|")}
          latestActivity={latestActivity} cursor={meta.nextActivityCursor} projectId={projectId} />
        <section className={styles.card} aria-labelledby="project-collaboration-heading">
          <h2 id="project-collaboration-heading">협업 공간</h2>
          {project.collaborationLinks.length ? <ul>{project.collaborationLinks.map(({ title, url }, index) =>
            <li key={`${index}:${url}`}><a href={url} target="_blank" rel="noreferrer">{title}</a></li>)}</ul>
            : <p>등록된 협업 링크가 없습니다.</p>}
        </section>
      </div>
      <section className={styles.card} aria-labelledby="project-members-heading">
        <h2 id="project-members-heading">팀원</h2>
        <ul className={styles.memberList}>{members.map(member => <li key={member.userId}>
          <button className={styles.teamMember} type="button" onClick={() => setSelected(member)}>
            {member.profileImageUrl && <Image className={styles.photo} src={member.profileImageUrl} width={28} height={28} alt="" unoptimized />}
            <strong>{member.nickname}</strong>
            <span className={styles.muted}>{member.role === "OWNER" ? "소유자" : "멤버"}</span>
          </button>
        </li>)}</ul>
        <Link className={styles.button} href={`/project/${projectId}/settings`}>전체 멤버 보기</Link>
      </section>
    </div>
    {selected && <MemberDetails projectId={projectId} member={selected} userId={userId} onClose={() => setSelected(null)} />}
  </main>;
}
