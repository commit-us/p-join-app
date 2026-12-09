import Image from "next/image";
import styles from "./project-management.module.css";

export default function ProjectLayout({ title, description, children }) {
  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      {children}
    </main>
  );
}

export function ProjectLoading() {
  return <main className={styles.page} role="status">프로젝트 정보를 불러오고 있습니다.</main>;
}

export function ProjectIcon({ name, size }) {
  return <Image src={`/project-management/${name}.svg`} width={size} height={size} alt="" />;
}
