import styles from "./UserDashboard.module.css";

export default function DashboardListSkeleton({ count = 2, loadingMessage }) {
  return (
    <>
      <p className={styles.skeletonAnnouncement} role="status">{loadingMessage}</p>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`${styles.card} ${styles.skeletonCard}`} aria-hidden="true">
          <div className={styles.cardContent}>
            <div className={`${styles.skeletonBar} ${styles.skeletonTitle}`} />
            <p className={`${styles.skeletonBar} ${styles.skeletonDescription}`} />
            <p className={`${styles.skeletonBar} ${styles.skeletonStatus}`} />
          </div>
          <div className={styles.cardFooter}>
            <span className={`${styles.skeletonBar} ${styles.skeletonStatus}`} />
            <span className={styles.skeletonAction} />
          </div>
        </div>
      ))}
    </>
  );
}
