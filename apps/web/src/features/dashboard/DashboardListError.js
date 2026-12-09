import Image from "next/image";
import styles from "./UserDashboard.module.css";

const errorTitles = {
  participating: "참여 중인 프로젝트를 불러오지 못했습니다",
  applications: "지원한 프로젝트를 불러오지 못했습니다",
  bookmarks: "북마크를 불러오지 못했습니다",
};

export default function DashboardListError({ tab, onRetry, isRetrying = false }) {
  return (
    <div className={styles.emptyState}>
      <span className={`${styles.emptyIcon} ${styles.errorIcon}`} aria-hidden="true">
        <Image src="/ic-alert-circle.svg" alt="" width={24} height={24} />
      </span>
      <div role="alert"><h2>{errorTitles[tab]}</h2></div>
      <button className={styles.primaryButton} type="button" disabled={isRetrying} onClick={() => onRetry()}>
        다시 시도
      </button>
    </div>
  );
}
