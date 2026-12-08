import Link from "next/link";
import PageErrorContent from "../components/page-error-content";
import PreviousPageButton from "../components/previous-page-button";
import { PAGE_ERROR_KIND, PAGE_ERROR_PRESETS } from "../lib/api/page-error";
import styles from "../components/page-error-state.module.css";

export const metadata = {
  title: "페이지를 찾을 수 없습니다 | P Join",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  const preset = PAGE_ERROR_PRESETS[PAGE_ERROR_KIND.NOT_FOUND];
  return (
    <PageErrorContent {...preset}>
      <Link className={styles.primaryAction} href="/project">프로젝트 목록</Link>
      <PreviousPageButton className={styles.secondaryAction} />
    </PageErrorContent>
  );
}
