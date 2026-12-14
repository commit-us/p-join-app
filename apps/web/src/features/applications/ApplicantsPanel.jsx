"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import Dialog from "../../components/overlay/Dialog";
import { ApiPageErrorState } from "../../components/page-error-state";
import { useToast } from "../../components/toast/ToastProvider";
import OpenChatButton from "../chat/open-chat-button";
import ProjectSupportChats from "../chat/project-support-chats";
import styles from "../project-management/ProjectWorkspace.module.css";
import { bulkRejectApplications, decideApplication, getPendingApplicationIds, getProjectApplicants,
  projectApplicantsKey, removeProjectMember } from "./api";

const labels = { all: "전체", member: "멤버", pending: "대기중", rejected: "거절", removed: "강퇴" };
const pageSize = 20;

export default function ApplicantsPanel({ projectId }) {
  const { user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const key = projectApplicantsKey(userId, projectId);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [search, setSearch] = useState("");
  const [q, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const query = useQuery({ queryKey: [...key, q, status, page], enabled: Boolean(userId), retry: false, gcTime: 0,
    queryFn: ({ signal }) => getProjectApplicants(projectId, { q, status, page, size: pageSize }, signal) });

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
      if (applicationIds.length) setConfirmation({ action: "bulk", applicationIds, label: `대기 지원 ${applicationIds.length}건` });
      else setError("거절할 대기 지원이 없습니다.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPreparing(false);
    }
  }

  async function confirm() {
    const { action, row, applicationIds } = confirmation;
    try {
      if (action === "bulk") {
        const { data } = await bulkRejectApplications(projectId, applicationIds);
        showToast(`${data.rejectedCount}건을 거절했습니다.${data.skippedApplicationIds.length ? ` 이미 처리된 ${data.skippedApplicationIds.length}건은 건너뛰었습니다.` : ""}`);
      } else if (action === "remove") {
        await removeProjectMember(projectId, row.applicant.userId);
        showToast("멤버를 강퇴했습니다.");
      } else {
        await decideApplication(projectId, row.id, action === "approve" ? "ACCEPTED" : "REJECTED");
        showToast(action === "approve" ? "지원을 승인했습니다." : "지원을 거절했습니다.");
      }
      if (page > 1 && query.data?.items.length === 1) setPage(page - 1);
      await refresh();
    } catch (failure) {
      if ([403, 404, 409].includes(failure.status)) {
        setError(failure.message);
        setConfirmation(null);
        await refresh();
        return;
      }
      throw failure;
    }
  }

  if (query.isError) return <ApiPageErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data) return <p role="status">지원자를 불러오는 중입니다.</p>;
  const { items, total } = query.data;
  const actionLabel = { approve: "승인", reject: "거절", bulk: "일괄 거절", remove: "강퇴" }[confirmation?.action];

  return <>
    <section className={styles.card} aria-label="지원자 및 멤버">
      <div className={styles.filters}>
        <form className={styles.row} onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search.trim()); }}>
          <label>닉네임 검색<input type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /></label>
          <button type="submit">검색</button>
        </form>
        <div className={styles.row} role="group" aria-label="지원 상태">
          {Object.entries(labels).map(([value, label]) => <button key={value} type="button" aria-pressed={status === value}
            onClick={() => { setStatus(value); setPage(1); }}>{label}</button>)}
        </div>
        <button type="button" disabled={preparing} onClick={prepareBulkReject}>대기 지원 전체 거절</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!items.length && <p>조건에 맞는 지원자나 멤버가 없습니다.</p>}
      <ul className={styles.applicantList}>
        {items.map(row => <li className={styles.applicantRow} key={`${row.status}:${row.id}`}>
          <div className={styles.row}>
            {row.applicant.profileImageUrl && <Image className={styles.photo} src={row.applicant.profileImageUrl}
              alt="" width={40} height={40} unoptimized />}
            <button type="button" className={styles.name} onClick={() => setSelected(row)}>{row.applicant.nickname}</button>
          </div>
          <strong>{labels[row.status]}</strong>
          <p className={styles.muted}>{row.comment || (row.status === "removed" ? "멤버십 종료 · 지원 기록 보존" : "")}</p>
          <div className={styles.actions}>
            {row.status === "pending" && <>
              <button className={styles.approve} type="button" onClick={() => setConfirmation({ action: "approve", row, label: row.applicant.nickname })}>승인</button>
              <button type="button" onClick={() => setConfirmation({ action: "reject", row, label: row.applicant.nickname })}>거절</button>
            </>}
            {(row.status === "member" || (row.status === "pending" && row.applicationId)) && <OpenChatButton applicationId={row.applicationId}
              projectId={projectId} participantId={row.applicant.userId} label={`${row.applicant.nickname}님과 채팅`}>채팅</OpenChatButton>}
            {row.status === "member" && <button type="button"
              onClick={() => setConfirmation({ action: "remove", row, label: row.applicant.nickname })}>강퇴</button>}
          </div>
        </li>)}
      </ul>
      {total > pageSize && <nav className={styles.row} aria-label="지원자 목록 페이지">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page} / {Math.ceil(total / pageSize)}</span>
        <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </section>
    <ProjectSupportChats projectId={projectId} />
    {selected && <Dialog open title={selected.applicant.nickname} onOpenChange={() => setSelected(null)}>
      <p>{labels[selected.status]}</p>
      <p className={styles.comment}>{selected.applicant.bio || "등록된 소개가 없습니다."}</p>
      {selected.applicant.websiteUrl && <a href={selected.applicant.websiteUrl} target="_blank" rel="noreferrer">웹사이트</a>}
    </Dialog>}
    <ConfirmDialog open={Boolean(confirmation)} onOpenChange={() => setConfirmation(null)}
      title={`지원자 관리 · ${actionLabel ?? ""}`} description={confirmation?.action === "remove"
        ? `${confirmation.label} 님의 프로젝트 접근 권한이 종료됩니다. 기존 지원 기록은 보존됩니다.`
        : `${confirmation?.label ?? ""} · ${actionLabel ?? ""} 처리할까요?`}
      confirmLabel={actionLabel} onConfirm={confirm} destructive={confirmation?.action !== "approve"} />
  </>;
}
