import ApplicantsPanel from "../../../../../features/applications/ApplicantsPanel";
import styles from "../../../../../features/project-management/ProjectWorkspace.module.css";

export default async function Page({ params }) {
  const { id } = await params;
  return <main className={styles.workspace}>
    <header className={styles.pageHeading}>
      <h1>지원자 관리</h1>
      <p>현재 멤버와 지원 상태를 확인하세요.</p>
    </header>
    <ApplicantsPanel projectId={id} />
  </main>;
}
