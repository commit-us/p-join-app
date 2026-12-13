"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import ProjectOwnerProfile from "./ProjectOwnerProfile";
import Dialog from "../../components/overlay/Dialog";
import { getProjectMembers } from "./project-api";
import styles from "./project-management.module.css";
import OpenChatButton from "../chat/open-chat-button.jsx";

function ProjectMembers({ projectId, viewerId, onOpenChat }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["project-members", viewerId, projectId, page],
    queryFn: ({ signal }) => getProjectMembers(projectId, page, signal),
    gcTime: 0,
  });

  if (query.isPending) return <p role="status">멤버를 불러오고 있습니다.</p>;
  if (query.isError) {
    return (
      <div className={styles.memberError}>
        <p role="alert">멤버를 불러오지 못했습니다.</p>
        <button className={styles.button} type="button" onClick={() => query.refetch()}>다시 시도</button>
      </div>
    );
  }

  const { items, totalPages } = query.data;
  return (
    <>
      {items.length
        ? items.map((profile) => <ProjectOwnerProfile
          key={profile.userId}
          profile={{ ...profile, avatarUrl: profile.profileImageUrl }}
          roleLabel={profile.role === "OWNER" ? "프로젝트 소유자" : "멤버"}
        >
          {profile.userId !== viewerId && <OpenChatButton projectId={projectId} participantId={profile.userId}
            className={styles.button} label={`${profile.nickname}님에게 메시지 보내기`} onOpen={onOpenChat} />}
        </ProjectOwnerProfile>)
        : <p>표시할 멤버가 없습니다.</p>}
      {(page > 1 || totalPages > 1) && (
        <div className={styles.actions} aria-label="멤버 목록 페이지">
          <button className={styles.button} type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
          <span>{page} 페이지</span>
          <button className={styles.button} type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>다음</button>
        </div>
      )}
    </>
  );
}

export default function ProjectMembersDialog({ projectId, viewerId, open, onOpenChange }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="프로젝트 멤버">
      {open && <ProjectMembers key={projectId} projectId={projectId} viewerId={viewerId} onOpenChat={() => onOpenChange(false)} />}
    </Dialog>
  );
}
