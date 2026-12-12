import Image from "next/image";
import styles from "./page-error-state.module.css";

export default function PageErrorContent({
  status,
  title,
  description,
  icon,
  announce = false,
  children,
}) {
  const headingId = `page-error-${status.replaceAll(" ", "-")}-title`;

  return (
    <main className={styles.page} aria-labelledby={headingId}>
      <section className={styles.content} role={announce ? "alert" : undefined}>
        <div className={styles.statusRow} aria-label={`오류 상태 ${status}`}>
          <span className={styles.iconBox} aria-hidden="true">
            {status === "500" && icon === "/ic-alert-circle.svg" ? (
              <span className={styles.serverErrorIcon} />
            ) : (
              <Image src={icon} width={24} height={24} alt="" />
            )}
          </span>
          <p className={styles.status}>{status}</p>
        </div>
        <h1 id={headingId} className={styles.title}>{title}</h1>
        <p className={styles.description}>{description}</p>
        <div className={styles.actions}>{children}</div>
      </section>
    </main>
  );
}
