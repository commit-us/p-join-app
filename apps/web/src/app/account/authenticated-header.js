import Image from "next/image";
import Link from "next/link";
import { profileInitial } from "./account-validation";
import styles from "./account.module.css";

export default function AuthenticatedHeader({ avatarUrl, nickname = "" }) {
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link className={styles.logo} href="/" aria-label="P Join 홈">
          <Image src="/pjoin-logo.png" width={120} height={40} alt="P Join" priority />
        </Link>
        <nav className={styles.navigation} aria-label="주요 메뉴">
          <Link href="/project">프로젝트 탐색</Link>
          <Link href="/admin/project">내 프로젝트</Link>
          <span className={styles.notification} aria-label="읽지 않은 알림 0개">
            <Image src="/notification-bell.svg" width={24} height={24} alt="" />
          </span>
          <span className={styles.headerAvatar} aria-hidden="true">
            {avatarUrl
              ? <Image src={avatarUrl} width={40} height={40} unoptimized alt="" />
              : profileInitial(nickname)}
          </span>
        </nav>
      </div>
    </header>
  );
}
