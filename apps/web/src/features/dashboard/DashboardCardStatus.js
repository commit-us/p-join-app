import Image from "next/image";
import styles from "./UserDashboard.module.css";

const statuses = {
  participating: { label: "참여 중", icon: "/ic-dashboard-participating.svg" },
  approved: { label: "승인", icon: "/ic-dashboard-approved.svg" },
  pending: { label: "대기", icon: "/ic-dashboard-pending.svg" },
  rejected: { label: "거절", icon: "/ic-dashboard-rejected.svg" },
  cancelled: { label: "취소", icon: "/ic-dashboard-cancelled.svg" },
  bookmarked: { label: "북마크", icon: "/ic-bookmark-outline.svg" },
};

export default function DashboardCardStatus({ status }) {
  const { label, icon } = statuses[status];
  return (
    <span className={styles.cardStatus}>
      <Image src={icon} alt="" width={16} height={16} />
      {label}
    </span>
  );
}
