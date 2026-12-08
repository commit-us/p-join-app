import styles from "../ProjectList.module.css";

function TechnologyOption({ children, checked, onChange }) {
  return (
    <label className={styles.technologyOption}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

export function ProjectListFilters({ options, selected, onToggle, onReset }) {
  return (
    <aside className={styles.filters} aria-labelledby="project-filters-title">
      <div className={styles.filterHeading}>
        <h2 id="project-filters-title">필터</h2>
        <button type="button" onClick={onReset}>초기화</button>
      </div>

      <fieldset className={styles.filterGroup}>
        <legend>모집 상태</legend>
        <label className={styles.recruitmentOption}>
          <input type="checkbox" role="switch" disabled />
          <span className={styles.switchTrack} aria-hidden="true" />
          모집 중만 보기
        </label>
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
