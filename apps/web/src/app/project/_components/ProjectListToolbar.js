import { useEffect, useRef } from "react";
import styles from "../ProjectList.module.css";

const SEARCH_DELAY_MS = 500;

export function ProjectListToolbar({ query, resetVersion, onSearch, onRegister }) {
  const timeout = useRef(null);
  const composing = useRef(false);
  const searchInput = useRef(null);
  const search = useRef(onSearch);

  useEffect(() => {
    search.current = onSearch;
  }, [onSearch]);

  useEffect(() => {
    function restoreSearch() {
      clearTimeout(timeout.current);
      composing.current = false;
      const params = new URLSearchParams(window.location.search);
      if (searchInput.current) searchInput.current.value = params.get("q") ?? "";
    }

    window.addEventListener("popstate", restoreSearch);
    return () => {
      window.removeEventListener("popstate", restoreSearch);
      clearTimeout(timeout.current);
    };
  }, []);

  useEffect(() => {
    if (!resetVersion) return;
    clearTimeout(timeout.current);
    composing.current = false;
    if (searchInput.current) searchInput.current.value = "";
  }, [resetVersion]);

  function submit(value, options) {
    const keyword = [...value.trim()].slice(0, 100).join("");
    search.current(keyword, options);
  }

  function schedule(value) {
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => submit(value, { replace: true }), SEARCH_DELAY_MS);
  }

  return (
    <form className={styles.toolbar} onSubmit={event => {
      event.preventDefault();
      if (composing.current) return;
      clearTimeout(timeout.current);
      submit(event.currentTarget.elements.q.value);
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
          ref={searchInput}
          defaultValue={query}
          onInput={event => schedule(event.currentTarget.value)}
          onCompositionStart={() => {
            composing.current = true;
            clearTimeout(timeout.current);
          }}
          onCompositionEnd={event => {
            composing.current = false;
            schedule(event.currentTarget.value);
          }}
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
