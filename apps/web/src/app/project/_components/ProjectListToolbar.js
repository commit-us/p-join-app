import styles from "../ProjectList.module.css";

export function ProjectListToolbar({ query, onSearch, onRegister }) {
  return (
    <form className={styles.toolbar} onSubmit={event => {
      event.preventDefault();
      onSearch(new FormData(event.currentTarget).get("q"));
    }}>
      <div className={styles.search}>
        <button type="submit" aria-label="검색">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="2" />
          <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        </button>
        <input
          type="search"
          aria-label="프로젝트명 검색"
          placeholder="프로젝트명 검색"
          name="q"
          defaultValue={query}
        />
      </div>
      <button type="button" className={styles.register} onClick={onRegister}>
        프로젝트 등록 <span aria-hidden="true">+</span>
      </button>
      <button type="button" className={styles.sort} disabled>
        최신순
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="m3.5 4.5 2.5 3 2.5-3" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
    </form>
  );
}
