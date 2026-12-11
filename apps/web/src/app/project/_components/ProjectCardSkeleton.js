import cardStyles from "./ProjectCard.module.css";
import styles from "./ProjectCardSkeleton.module.css";

export default function ProjectCardSkeleton() {
  return (
    <li aria-hidden="true">
      <div className={cardStyles.card}>
        <span className={styles.status} />
        <span className={styles.title} />
        <span className={styles.description} />
        <div className={cardStyles.technologies}>
          <span className={styles.technology} />
          <span className={styles.technology} />
        </div>
        <div className={cardStyles.footer}>
          <span className={styles.metadata} />
          <div className={cardStyles.reactions}>
            <span className={styles.reaction} />
            <span className={styles.reaction} />
          </div>
        </div>
      </div>
    </li>
  );
}
