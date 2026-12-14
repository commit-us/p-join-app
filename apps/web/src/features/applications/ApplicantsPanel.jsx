"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import ApplicantProfileDialog from "./ApplicantProfileDialog";
import SelectDropdown from "../../components/dropdown/SelectDropdown";
import { ApiPageErrorState } from "../../components/page-error-state";
import { useToast } from "../../components/toast/ToastProvider";
import { chatClient } from "../chat/client.js";
import OpenChatButton from "../chat/open-chat-button";
import ChatIcon from "../chat/ChatIcon";
import styles from "../project-management/ProjectWorkspace.module.css";
import projectListStyles from "../../app/project/ProjectList.module.css";
import projectCardStyles from "../../app/project/_components/ProjectCard.module.css";
import { bulkRejectApplications, decideApplication, getPendingApplicationIds, getProjectApplicants,
  getProjectOverview, projectApplicantsKey, removeProjectMember } from "./api";

const tabs = [ ["all", "전체"], ["pending", "대기"], ["member", "멤버"], ["rejected", "거절"] ];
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
  const chatsQuery = useQuery({ queryKey: ["project-chat-unread", userId, projectId], enabled: Boolean(userId), retry: false, gcTime: 0,
    queryFn: () => chatClient.unread(projectId), refetchInterval: 15_000 });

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
  const unreadMessages = chatsQuery.data?.unreadCount;
  const weeklyChange = counts.weeklyChange ?? 0;
  const weeklyChangeLabel = weeklyChange > 0 ? `지난주보다 +${weeklyChange}`
    : weeklyChange < 0 ? `지난주보다 ${weeklyChange}` : "지난주와 동일";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const recruitmentOpen = project?.lifecycleStatus === "active" && !project?.recruitmentClosedAt &&
    (!project.recruitmentEndAt || project.recruitmentEndAt >= today);
  const memberCountLabel = project?.recruitmentTarget === null || project?.recruitmentTarget === undefined
    ? `${counts.member ?? 0}명 승인`
    : `정원 ${project.recruitmentTarget}명 중`;
  const actionLabel = { approve: "승인", reject: "거절", bulk: "전체거절", remove: "추방" }[confirmation?.action];

  return <>
    <section className={`${styles.card} ${styles.applicantsCard}`} aria-label="지원자 및 멤버">
      <div className={styles.applicantSituation} aria-label="지원 상황판">
        <div className={styles.applicantSituationHeading}>
          <div className={styles.applicantSituationTitle}>
            <h2>{project?.title ?? "프로젝트 지원 현황"}</h2>
            {project && <span className={`${styles.applicantRecruitmentStatus} ${recruitmentOpen ? projectCardStyles.open : projectCardStyles.closed}`}>
              {recruitmentOpen ? "모집 중" : "모집 마감"}
            </span>}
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
            <span>멤버</span><strong>{counts.member ?? 0}</strong><small>{memberCountLabel}</small>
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
        <div className={styles.applicantToolbarActions}>
          {["all", "pending"].includes(status) && <button className={styles.applicantBulkReject} type="button"
            disabled={preparing || counts.pending === 0} onClick={prepareBulkReject}
            title="대기 중인 지원만 전체 거절합니다. 멤버는 추방되지 않습니다.">전체거절</button>}
          <SelectDropdown label="정렬" options={sortOptions} value={sort} onChange={value => { setSort(value); setPage(1); }} />
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={styles.applicantTable}>
        <div className={styles.applicantTableHeader} aria-hidden="true">
          <span>지원자</span><span>지원일</span><span>상태</span><span>지원 코멘트</span><span />
        </div>
      {!items.length && <div className={styles.applicantEmpty} role="status">
        <p>현재 지원자가 없습니다.</p>
      </div>}
      {items.length > 0 && <ul className={styles.applicantList}>
        {items.map(row => <li className={`${styles.applicantRow} ${row.status === "member" ? styles.memberApplicantRow : ""}`}
          key={`${row.status}:${row.id}`}>
          <button type="button" className={styles.applicantRowProfile} aria-label={`${row.applicant.nickname} 지원자 프로필 보기`}
            onClick={() => setSelected(row)} />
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
              <button className={styles.reject} type="button" onClick={() => setConfirmation({ action: "reject", row, label: row.applicant.nickname })}>거절</button>
            </>}
            {row.status === "member" && <button className={styles.destructive} type="button" onClick={() => setConfirmation({ action: "remove", row, label: row.applicant.nickname })}>추방</button>}
            {(row.applicationId || row.status === "member") && <OpenChatButton className={styles.chatIconButton} applicationId={row.applicationId}
              projectId={projectId} participantId={row.applicant.userId} label={`${row.applicant.nickname}님과 채팅`}>
              <ChatIcon />
            </OpenChatButton>}
          </div>
        </li>)}
      </ul>}
      </div>
      {total > pageSize && <nav className={styles.applicantPagination} aria-label="지원자 목록 페이지">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page} / {Math.ceil(total / pageSize)}</span>
        <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </section>
    {selected && <ApplicantProfileDialog row={selected} submittedAt={formatDate(selected.createdAt)} onClose={() => setSelected(null)} />}
    <ConfirmDialog open={Boolean(confirmation)} onOpenChange={() => setConfirmation(null)}
      title={confirmation?.action === "bulk" ? "지원 전체거절" : `지원자 ${actionLabel ?? ""}`}
      description={confirmation?.action === "bulk"
        ? `이 프로젝트의 대기 지원자 ${confirmation.applicationIds.length}명의 지원을 모두 거절할까요? 멤버는 추방되지 않습니다.`
        : confirmation?.action === "remove"
        ? `${confirmation.label}님을 프로젝트에서 추방할까요? 기존 대화 기록은 유지됩니다.`
        : `${confirmation?.label ?? ""}님을 ${actionLabel ?? ""} 처리할까요?`}
      confirmLabel={actionLabel} onConfirm={confirm} destructive={confirmation?.action !== "approve"} />
  </>;
}
