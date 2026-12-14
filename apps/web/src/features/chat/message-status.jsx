import styles from "./message-status.module.css";

export default function MessageStatus({ state = "sent", incoming = false, simulated = false, unreadCount, recipientCount }) {
  const read = state === "read";
  const label = state === "unknown" ? "읽음 확인 중" : incoming ? read ? "내가 읽음" : "내가 안 읽음"
    : read ? "상대방 읽음" : recipientCount > 1 && unreadCount > 0 ? `안 읽음 ${unreadCount}` : "상대방 안 읽음";
  const title = state === "unknown" ? "서버의 읽음 상태를 확인하고 있습니다"
    : incoming ? read ? "내 읽음 위치가 서버에 저장되었습니다" : "아직 내 읽음 위치가 저장되지 않은 메시지입니다"
      : read ? "상대방이 메시지를 읽었습니다" : "서버에 저장되었으며 상대방이 아직 읽지 않은 메시지입니다";
  return <span className={`${styles.status} ${read ? styles.read : ""}`}
    aria-label={`${label}${simulated ? " (미리보기)" : ""}`} title={simulated ? "실제 읽음이 아닌 목 상태입니다" : title}>
    {read && <svg width="17" height="12" viewBox="0 0 20 14" fill="none" aria-hidden="true">
      <path d="m1 7 4 4L15 1" /><path d="m9 10 1 1L20 1" />
    </svg>}<span>{label}</span>
  </span>;
}
