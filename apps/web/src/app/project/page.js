import { Suspense } from "react";
import ProjectList from "./_components/ProjectList";
import styles from "./ProjectList.module.css";

export default function Page() {
  return (
    <main className={styles.page}>
      <div className={styles.intro}>
        <h1>팀 프로젝트를 찾아보세요</h1>
        <p>관심 있는 프로젝트를 둘러보고, 함께 만들 팀원을 만나보세요.</p>
      </div>
      <Suspense fallback={<p role="status">프로젝트를 불러오는 중입니다.</p>}>
        <ProjectList />
      </Suspense>
    </main>
  );
}
