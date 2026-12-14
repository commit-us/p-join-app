"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import { useToast } from "../../components/toast/ToastProvider";
import { projectApplicantsKey, removeProjectMember } from "../applications/api";
import styles from "./ProjectWorkspace.module.css";
import { getWorkspaceMembers, workspaceKey } from "./workspace-api";

const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" });

export default function WorkspaceMembers({ projectId, actorId, isOwner, onChanged }) {
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = workspaceKey(actorId, projectId);
  const query = useQuery({ queryKey: [...key, "members", page], gcTime: 0, retry: false,
    queryFn: ({ signal }) => getWorkspaceMembers(projectId, page, signal) });

  async function remove() {
    try {
      await removeProjectMember(projectId, target.userId);
    } catch (error) {
      if ([403, 404, 409].includes(error.status)) {
        toast(error.message, { tone: "error" });
        await Promise.all([queryClient.invalidateQueries({ queryKey: key }), onChanged()]);
        return;
      }
      throw error;
    }
    toast("멤버를 강퇴했습니다.");
    if (page > 1 && query.data?.items.length === 1) setPage(page - 1);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: projectApplicantsKey(actorId, projectId) }),
      onChanged(),
    ]);
  }

  return <section className={styles.card} aria-labelledby="workspace-members-heading">
    <h2 id="workspace-members-heading">프로젝트 멤버</h2>
    {query.isPending && <p role="status">멤버를 불러오는 중입니다.</p>}
    {query.isError && <p role="alert">{query.error.message} <button type="button" onClick={() => query.refetch()}>다시 시도</button></p>}
    {query.data && <>
      <ul className={styles.list}>{query.data.items.map(member => <li key={member.userId} className={styles.row}>
        {member.profileImageUrl && <Image className={styles.photo} src={member.profileImageUrl} width={40} height={40} alt="" unoptimized />}
        <strong>{member.nickname}</strong><span>{member.role === "OWNER" ? "소유자" : "멤버"}</span>
        <time dateTime={member.joinedAt}>{dateFormat.format(new Date(member.joinedAt))}</time>
        {isOwner && member.role === "MEMBER" && <button type="button" onClick={() => setTarget(member)}>강퇴</button>}
      </li>)}</ul>
      {query.data.totalPages > 1 && <nav className={styles.row} aria-label="프로젝트 멤버 페이지">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page} / {query.data.totalPages}</span>
        <button type="button" disabled={page >= query.data.totalPages} onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
    <ConfirmDialog open={target !== null} onOpenChange={() => setTarget(null)} title="멤버를 강퇴할까요?"
      description={`${target?.nickname ?? ""} 님은 프로젝트 내부 정보에 접근할 수 없습니다. 기존 지원 기록은 보존됩니다.`}
      confirmLabel="강퇴" onConfirm={remove} destructive />
  </section>;
}
