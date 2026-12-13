import { Suspense } from "react";
import ProjectList from "./_components/ProjectList";
import styles from "./ProjectList.module.css";

export default function Page() {
  return (
    <Suspense fallback={<main className={styles.page}><p role="status">프로젝트를 불러오는 중입니다.</p></main>}>
      <ProjectList />
    </Suspense>
  );
}
