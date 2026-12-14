"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import Image from "next/image";
import { avatarImageSrc } from "../../lib/profile/avatar-url.js";
import Dialog from "../../components/overlay/Dialog";
import { getProjectMembers } from "./project-api";
import styles from "./project-management.module.css";
import OpenChatButton from "../chat/open-chat-button.jsx";
import ChatIcon from "../chat/ChatIcon.jsx";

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
        ? <ul className={styles.dialogMemberList}>{items.map((profile) => (
          <li className={styles.dialogMemberRow} key={profile.userId}>
            <div className={styles.dialogMemberIdentity}>
              {profile.profileImageUrl
                ? <Image className={styles.memberAvatar} src={avatarImageSrc(profile.profileImageUrl)} width={44} height={44} alt="" unoptimized />
                : <span className={`${styles.memberAvatar} ${styles.dialogMemberInitial}`} aria-hidden="true">{[...(profile.nickname ?? "")][0] ?? "P"}</span>}
              <strong className={styles.dialogMemberName}>{profile.nickname}</strong>
            </div>
            <span className={profile.role === "OWNER" ? styles.dialogOwnerBadge : styles.dialogMemberBadge}>
              {profile.role === "OWNER" ? "오너" : "멤버"}
            </span>
            <div className={styles.dialogMemberAction}>
              {profile.userId !== viewerId && <OpenChatButton projectId={projectId} participantId={profile.userId}
                className={styles.dialogMemberChat} label={`${profile.nickname}님에게 메시지 보내기`} onOpen={onOpenChat}>
                <ChatIcon />
              </OpenChatButton>}
            </div>
          </li>
        ))}</ul>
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
