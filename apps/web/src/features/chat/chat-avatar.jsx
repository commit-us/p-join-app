import Image from "next/image";
import styles from "./chat-widget.module.css";

export default function ChatAvatar({ user, small = false }) {
  return <span className={`${styles.avatar} ${small ? styles.smallAvatar : ""}`} aria-hidden="true">
    {user?.avatarUrl ? <Image src={user.avatarUrl} width={small ? 24 : 40} height={small ? 24 : 40}
      alt="" unoptimized /> : (user?.nickname ?? "?").slice(0, 1)}
  </span>;
}
