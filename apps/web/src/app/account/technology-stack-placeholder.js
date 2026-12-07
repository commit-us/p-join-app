import Image from "next/image";
import styles from "./account.module.css";

export default function TechnologyStackPlaceholder() {
  return (
    <section className={`${styles.card} ${styles.techStackCard}`} aria-labelledby="tech-stack-title">
      <div className={styles.techStackHeading}>
        <h2 id="tech-stack-title">기술 스택</h2>
        <span className={styles.comingSoon}>준비 중</span>
      </div>
      <p>프로필에 표시할 기술 스택 편집 기능을 준비하고 있습니다.</p>
      <label className={styles.srOnly} htmlFor="tech-stack-search">기술 스택 검색</label>
      <div className={styles.techStackSearch} aria-disabled="true">
        <Image src="/tech-stack-search.svg" width={18} height={18} alt="" />
        <input id="tech-stack-search" type="search" placeholder="기술 스택을 검색하세요" disabled />
      </div>
    </section>
  );
}
