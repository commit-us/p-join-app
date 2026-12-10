import { useId } from "react";
import styles from "../ProjectList.module.css";

const recruitmentOptions = [
  { value: "all", label: "전체" },
  { value: "open", label: "모집 중" },
  { value: "closed", label: "마감" },
];

function TechnologyOption({ children, checked, disabled, onChange }) {
  return (
    <label className={styles.technologyOption}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} />
      {children}
    </label>
  );
}

export function ProjectListFilters({
  options, selected, availableTechnologies, technologiesPending, technologiesFailed, onRetryTechnologies,
  recruitmentStatus, onRecruitmentChange, onToggle, onReset,
}) {
  const groupName = useId();

  return (
    <aside className={styles.filters} aria-labelledby="project-filters-title">
      <div className={styles.filterHeading}>
        <h2 id="project-filters-title">필터</h2>
        <button type="button" onClick={onReset}>초기화</button>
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
                onChange={() => onRecruitmentChange(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.filterGroup}>
        <legend>기술 스택</legend>
        {technologiesPending && <p role="status">기술 스택을 불러오는 중입니다.</p>}
        {technologiesFailed && (
          <div>
            <p role="alert">기술 스택을 불러오지 못했습니다.</p>
            <button type="button" onClick={onRetryTechnologies}>다시 시도</button>
          </div>
        )}
        <div className={styles.technologyOptions}>
          {options.map(name => {
            const checked = selected.includes(name);
            return (
              <TechnologyOption
                key={name}
                checked={checked}
                disabled={!checked && !availableTechnologies.has(name)}
                onChange={() => onToggle(name)}
              >
                {name}
              </TechnologyOption>
            );
          })}
        </div>
      </fieldset>
    </aside>
  );
}
