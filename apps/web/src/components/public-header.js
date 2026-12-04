import Image from "next/image";
import Link from "next/link";
import styles from "./public-header.module.css";

export default function PublicHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link className={styles.logoLink} href="/" aria-label="P Join 홈">
          <Image src="/pjoin-logo.png" width={120} height={40} alt="P Join" priority />
        </Link>
        <Link className={styles.exploreLink} href="/project">프로젝트 탐색</Link>
      </div>
    </header>
  );
}
