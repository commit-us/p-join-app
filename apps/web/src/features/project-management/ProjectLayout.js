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

export function CollaborationSpace({ editing = false }) {
  return (
    <section className={`${styles.panel} ${styles.collaboration} ${editing ? styles.collaborationSettings : ""}`}>
      <h2>협업 공간</h2>
      <p className={styles.muted}>프로젝트 진행 상황과 작업을 확인하세요.</p>
      <dl className={styles.links}>
        {["Discord", "오픈카톡", "Notion"].map((service) => (
          <div key={service}>
            <dt>{service}</dt>
            <dd>연결 정보 없음</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
