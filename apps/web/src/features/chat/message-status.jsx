import styles from "./message-status.module.css";

export default function MessageStatus({ state = "sent", simulated = false, unreadCount, recipientCount }) {
  const read = state === "read", label = read ? "읽음" : recipientCount > 1 && unreadCount > 0 ? `안 읽음 ${unreadCount}` : "전송됨";
  return <span className={`${styles.status} ${read ? styles.read : ""}`}
    aria-label={`${label}${simulated ? " (미리보기)" : ""}`} title={simulated ? "가상 상대의 읽음 상태입니다" : read ? "상대 참여자가 메시지를 읽었습니다" : "서버에 저장된 메시지입니다"}>
    {read && <svg width="17" height="12" viewBox="0 0 20 14" fill="none" aria-hidden="true">
      <path d="m1 7 4 4L15 1" /><path d="m9 10 1 1L20 1" />
    </svg>}<span>{label}</span>
  </span>;
}
