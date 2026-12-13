"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuthSession } from "../../components/auth-session";
import { chatClient } from "./client.js";
import { listProjectChats } from "./open-chat.js";
import OpenChatButton from "./open-chat-button.jsx";
import styles from "./project-support-chats.module.css";

export default function ProjectSupportChats({ projectId }) {
  const { status, user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  const query = useQuery({
    queryKey: ["support-chat-project", userId, projectId],
    queryFn: () => listProjectChats(chatClient, projectId),
    enabled: status === "authenticated" && Boolean(userId && projectId),
    gcTime: 0,
    retry: false,
  });

  return <section className={styles.section} aria-labelledby="support-chat-heading">
    <h2 id="support-chat-heading">프로젝트 대화</h2>
    <p>지원 대화와 지원 전 프로젝트 문의를 확인할 수 있습니다.</p>
    {status === "checking" && <p role="status">로그인 상태를 확인하고 있습니다.</p>}
    {status === "unauthenticated" && <p>로그인 후 지원 대화를 확인해 주세요.</p>}
    {status === "unavailable" && <p role="alert">로그인 상태를 확인하지 못했습니다. 새로고침해 주세요.</p>}
    {status === "authenticated" && <>
      {query.isPending && <p role="status">지원 대화를 불러오는 중입니다.</p>}
      {query.isError && <div role="alert">
        <p>지원 대화를 불러오지 못했습니다.</p>
        <button type="button" onClick={() => query.refetch()}>다시 시도</button>
      </div>}
      {query.isSuccess && !query.data.length && <p>이 프로젝트에서 참여 중인 지원 대화가 없습니다.</p>}
      {query.isSuccess && <ul className={styles.list}>
        {query.data.map((chat) => <li key={chat.kind === "inquiry" ? chat.inquiryChatId : chat.applicationId}>
          <div><strong>{chat.participant.nickname}</strong><p>{chat.lastMessage?.body ?? "아직 메시지가 없습니다."}</p></div>
          <OpenChatButton applicationId={chat.applicationId} inquiryChatId={chat.inquiryChatId}
            label={`${chat.participant.nickname}님에게 메시지 보내기`} />
        </li>)}
      </ul>}
    </>}
  </section>;
}
