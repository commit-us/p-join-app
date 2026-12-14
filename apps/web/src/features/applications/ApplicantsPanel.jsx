"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import Dialog from "../../components/overlay/Dialog";
import SelectDropdown from "../../components/dropdown/SelectDropdown";
import { ApiPageErrorState } from "../../components/page-error-state";
import { useToast } from "../../components/toast/ToastProvider";
import { chatClient } from "../chat/client.js";
import { listProjectChats } from "../chat/open-chat.js";
import OpenChatButton from "../chat/open-chat-button";
import styles from "../project-management/ProjectWorkspace.module.css";
import projectListStyles from "../../app/project/ProjectList.module.css";
import { bulkRejectApplications, decideApplication, getPendingApplicationIds, getProjectApplicants,
  getProjectOverview, projectApplicantsKey, removeProjectMember } from "./api";

const tabs = [ ["all", "전체"], ["pending", "대기"], ["member", "승인"], ["rejected", "거절"] ];
const sortOptions = [{ value: "newest", label: "최신순" }, { value: "oldest", label: "오래된순" }];
const labels = { all: "전체", member: "멤버", pending: "대기", rejected: "거절", removed: "추방" };
const pageSize = 20;
const timeFormatter = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" });

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
  const submitted = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
  if (submitted === today) return `오늘 ${timeFormatter.format(date)}`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (submitted === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(yesterday)) return `어제 ${timeFormatter.format(date)}`;
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" }).format(date);
}

export default function ApplicantsPanel({ projectId }) {
  const { user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const key = projectApplicantsKey(userId, projectId);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [search, setSearch] = useState("");
  const [q, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const query = useQuery({ queryKey: [...key, q, status, sort, page], enabled: Boolean(userId), retry: false, gcTime: 0,
    queryFn: ({ signal }) => getProjectApplicants(projectId, { q, status, sort, page, size: pageSize }, signal) });
  const overviewQuery = useQuery({ queryKey: ["project-overview", userId, projectId], enabled: Boolean(userId), retry: false, gcTime: 0,
    queryFn: ({ signal }) => getProjectOverview(projectId, signal) });
  const chatsQuery = useQuery({ queryKey: ["support-chat-project", userId, projectId], enabled: Boolean(userId), retry: false, gcTime: 0,
    queryFn: () => listProjectChats(chatClient, projectId) });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ["project-workspace", userId, projectId] });
  }

  async function prepareBulkReject() {
    if (preparing) return;
    setPreparing(true);
    setError("");
    try {
      const { applicationIds } = await getPendingApplicationIds(projectId);
      if (applicationIds.length) setConfirmation({ action: "bulk", applicationIds, label: `대기 지원자 ${applicationIds.length}명` });
      else setError("일괄 거절할 대기 지원자가 없습니다.");
    } catch (failure) { setError(failure.message); }
    finally { setPreparing(false); }
  }

  async function confirm() {
    const { action, row, applicationIds } = confirmation;
    try {
      if (action === "bulk") {
        const { data } = await bulkRejectApplications(projectId, applicationIds);
        showToast(`${data.rejectedCount}명을 거절했습니다.${data.skippedApplicationIds.length ? ` 이미 처리된 ${data.skippedApplicationIds.length}명은 건너뛰었습니다.` : ""}`);
      } else if (action === "remove") {
        await removeProjectMember(projectId, row.applicant.userId);
        showToast("멤버를 추방했습니다.");
      } else {
        await decideApplication(projectId, row.id, action === "approve" ? "ACCEPTED" : "REJECTED");
        showToast(action === "approve" ? "승인했습니다." : "거절했습니다.");
      }
      if (page > 1 && query.data?.items.length === 1) setPage(page - 1);
      await refresh();
    } catch (failure) {
      if ([403, 404, 409].includes(failure.status)) {
        setError(failure.message); setConfirmation(null); await refresh(); return;
      }
      throw failure;
    }
  }

  if (query.isError) return <ApiPageErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data) return <p role="status">지원자 목록을 불러오는 중입니다.</p>;
  const { items, total, counts = {} } = query.data;
  const project = overviewQuery.data;
  const unreadMessages = chatsQuery.data?.reduce((sum, chat) => sum + (chat.unreadCount ?? 0), 0);
  const weeklyChange = counts.weeklyChange ?? 0;
  const weeklyChangeLabel = weeklyChange > 0 ? `지난주보다 +${weeklyChange}`
    : weeklyChange < 0 ? `지난주보다 ${weeklyChange}` : "지난주와 동일";
  const recruitmentOpen = project?.lifecycleStatus === "active" && !project?.recruitmentClosedAt;
  const memberCountLabel = project?.recruitmentTarget === null || project?.recruitmentTarget === undefined
    ? `${counts.member ?? 0}명 승인`
    : `정원 ${project.recruitmentTarget}명 중`;
  const actionLabel = { approve: "승인", reject: "거절", bulk: "일괄 거절", remove: "추방" }[confirmation?.action];

  return <>
    <section className={`${styles.card} ${styles.applicantsCard}`} aria-label="지원자 및 멤버">
      <div className={styles.applicantSituation} aria-label="지원 상황판">
        <div className={styles.applicantSituationHeading}>
          <div>
            <h2>{project?.title ?? "프로젝트 지원 현황"}</h2>
            <p><span className={recruitmentOpen ? styles.recruitmentOpen : styles.recruitmentClosed}>{recruitmentOpen ? "모집 중" : "모집 종료"}</span>
              <span aria-hidden="true"> · </span>지원자와 팀 현황을 확인하세요</p>
          </div>
          <Link href={`/project/${encodeURIComponent(projectId)}`}>공고 보기 <span aria-hidden="true">↗</span></Link>
        </div>
        <div className={styles.applicantOverview}>
          <div className={styles.applicantMetric}>
            <span>전체 지원</span><strong>{counts.all ?? 0}</strong><small>{weeklyChangeLabel}</small>
          </div>
          <div className={styles.applicantMetric}>
            <span>검토 대기</span><strong>{counts.pending ?? 0}</strong><small>빠른 검토를 권장해요</small>
          </div>
          <div className={`${styles.applicantMetric} ${styles.memberMetric}`}>
            <span>승인 멤버</span><strong>{counts.member ?? 0}</strong><small>{memberCountLabel}</small>
          </div>
          <div className={styles.applicantMetric}>
            <span>미확인 메시지</span><strong>{unreadMessages ?? "—"}</strong><small>지원자와 대화를 이어가세요</small>
          </div>
        </div>
      </div>
      <div className={styles.applicantToolbar}>
        <form className={styles.applicantSearch} onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search.trim()); }}>
          <input className={projectListStyles.search} aria-label="지원자 검색" type="search" placeholder="닉네임으로 검색" value={search} maxLength={100}
            onChange={event => setSearch(event.target.value)} />
        </form>
        <div className={styles.applicantTabs} role="tablist" aria-label="지원자 상태">
          {tabs.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={status === value}
            onClick={() => { setStatus(value); setPage(1); }}>{label}<span>{counts[value] ?? 0}</span></button>)}
        </div>
        <SelectDropdown label="정렬" options={sortOptions} value={sort} onChange={value => { setSort(value); setPage(1); }} />
      </div>
      {status === "pending" && <div className={styles.applicantBulkActions}>
        <button type="button" disabled={preparing} onClick={prepareBulkReject}>대기 지원자 전체 거절</button>
      </div>}
      {error && <p role="alert">{error}</p>}
      {!items.length && <p className={styles.muted}>조건에 맞는 지원자나 멤버가 없습니다.</p>}
      <div className={styles.applicantTable}>
        <div className={styles.applicantTableHeader} aria-hidden="true">
          <span>지원자</span><span>지원일</span><span>상태</span><span>지원 코멘트</span><span />
        </div>
      <ul className={styles.applicantList}>
        {items.map(row => <li className={`${styles.applicantRow} ${row.status === "member" ? styles.memberApplicantRow : ""}`}
          key={`${row.status}:${row.id}`}>
          <div className={styles.applicantIdentity}>
            {row.applicant.profileImageUrl
              ? <Image className={styles.photo} src={row.applicant.profileImageUrl} alt="" width={44} height={44} unoptimized />
              : <span className={styles.applicantInitial} aria-hidden="true">{[...(row.applicant.nickname || "?")][0]}</span>}
            <button type="button" className={styles.name} onClick={() => setSelected(row)}>{row.applicant.nickname}</button>
          </div>
          <time className={styles.applicantDate} dateTime={row.createdAt}>{formatDate(row.createdAt)}</time>
          <strong className={row.status === "member" ? styles.memberStatus : styles.applicantStatus}>{labels[row.status]}</strong>
          <button type="button" className={styles.applicantComment} onClick={() => setSelected(row)} title={row.comment || "지원 코멘트 없음"}>
            {row.comment || "지원 코멘트가 없습니다."}
          </button>
          <div className={styles.applicantActions}>
            {row.status === "pending" && <>
              <button className={styles.approve} type="button" onClick={() => setConfirmation({ action: "approve", row, label: row.applicant.nickname })}>승인</button>
              <button type="button" onClick={() => setConfirmation({ action: "reject", row, label: row.applicant.nickname })}>거절</button>
            </>}
            {row.status === "member" && <button type="button" onClick={() => setConfirmation({ action: "remove", row, label: row.applicant.nickname })}>추방</button>}
            {row.applicationId && <OpenChatButton className={styles.chatIconButton} applicationId={row.applicationId}
              projectId={projectId} participantId={row.applicant.userId} label={`${row.applicant.nickname}님과 채팅`}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" />
              </svg>
            </OpenChatButton>}
          </div>
        </li>)}
      </ul>
      </div>
      {total > pageSize && <nav className={styles.applicantPagination} aria-label="지원자 목록 페이지">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page} / {Math.ceil(total / pageSize)}</span>
        <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </section>
    {selected && <Dialog open title={selected.applicant.nickname} onOpenChange={() => setSelected(null)}>
      <p className={selected.status === "member" ? styles.memberStatus : styles.applicantStatus}>{labels[selected.status]}</p>
      <h3>지원 코멘트</h3><p className={styles.comment}>{selected.comment || "지원 코멘트가 없습니다."}</p>
      <h3>프로필</h3><p className={styles.comment}>{selected.applicant.bio || "등록된 자기소개가 없습니다."}</p>
      <h3>기술 스택</h3><p>{selected.applicant.techStacks?.length ? selected.applicant.techStacks.join(" · ") : "등록된 기술 스택이 없습니다."}</p>
      <h3>GitHub 대표 프로젝트</h3>
      {selected.applicant.githubProjects?.length ? <ul className={styles.profileLinks}>{selected.applicant.githubProjects.map(repo =>
        <li key={repo.url}><a href={repo.url} target="_blank" rel="noreferrer">{repo.name}</a>{repo.language && <span> · {repo.language}</span>}</li>)}</ul>
        : <p>등록된 대표 프로젝트가 없습니다.</p>}
      <h3>외부 포트폴리오</h3>
      {selected.applicant.websiteUrl ? <a href={selected.applicant.websiteUrl} target="_blank" rel="noreferrer">포트폴리오 열기</a> : <p>등록된 외부 포트폴리오가 없습니다.</p>}
    </Dialog>}
    <ConfirmDialog open={Boolean(confirmation)} onOpenChange={() => setConfirmation(null)}
      title={`지원자 ${actionLabel ?? ""}`} description={confirmation?.action === "remove"
        ? `${confirmation.label}님을 프로젝트에서 추방할까요? 기존 대화 기록은 유지됩니다.`
        : `${confirmation?.label ?? ""}님을 ${actionLabel ?? ""} 처리할까요?`}
      confirmLabel={actionLabel} onConfirm={confirm} destructive={confirmation?.action !== "approve"} />
  </>;
}
