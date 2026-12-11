import TechStackPicker from "../../features/project-management/TechStackPicker";
import styles from "./account.module.css";

export default function TechnologyStackCard({ value, onChange, disabled, error }) {
  return (
    <section className={`${styles.card} ${styles.techStackCard}`} aria-labelledby="profile-tech-stack-title">
      <h2 id="profile-tech-stack-title">기술 스택</h2>
      <p>선택 사항 · 검색하여 기술 스택을 추가하세요.</p>
      <TechStackPicker
        inputId="profile-tech-stack"
        searchLabel="기술 스택 검색"
        overlay
        value={value}
        onChange={onChange}
        disabled={disabled}
        error={error}
      />
    </section>
  );
}
