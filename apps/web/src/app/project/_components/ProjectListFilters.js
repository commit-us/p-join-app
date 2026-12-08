import { useId, useState } from "react";
import styles from "../ProjectList.module.css";

const recruitmentOptions = [
  { value: "all", label: "전체" },
  { value: "open", label: "모집 중" },
  { value: "closed", label: "마감" },
];

function TechnologyOption({ children, checked, onChange }) {
  return (
    <label className={styles.technologyOption}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

export function ProjectListFilters({ options, selected, onToggle, onReset }) {
  const groupName = useId();
  const [recruitmentStatus, setRecruitmentStatus] = useState("all");

  function resetFilters() {
    setRecruitmentStatus("all");
    onReset();
  }

  return (
    <aside className={styles.filters} aria-labelledby="project-filters-title">
      <div className={styles.filterHeading}>
        <h2 id="project-filters-title">필터</h2>
        <button type="button" onClick={resetFilters}>초기화</button>
      </div>

      <fieldset className={styles.filterGroup}>
        <legend>모집 상태</legend>
        <div className={styles.recruitmentOptions}>
          {recruitmentOptions.map(({ value, label }) => (
            <label key={value} className={styles.recruitmentChoice}>
              <input
                type="radio"
                name={groupName}
                value={value}
                checked={recruitmentStatus === value}
                onChange={() => setRecruitmentStatus(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.filterGroup}>
        <legend>기술 스택</legend>
        <div className={styles.technologyOptions}>
          {options.map(name => (
            <TechnologyOption key={name} checked={selected.includes(name)} onChange={() => onToggle(name)}>
              {name}
            </TechnologyOption>
          ))}
        </div>
      </fieldset>
    </aside>
  );
}
