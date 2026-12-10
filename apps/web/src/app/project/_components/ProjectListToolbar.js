import { useEffect, useRef } from "react";
import ProjectSortDropdown from "./ProjectSortDropdown";
import styles from "../ProjectList.module.css";

const SEARCH_DELAY_MS = 500;

function normalizeKeyword(value) {
  return [...value.trim()].slice(0, 100).join("");
}

export function ProjectListToolbar({ query, resetVersion, onSearchPendingChange, onSearch, onRegister, sort, onSortChange }) {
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

  function schedule(value) {
    clearTimeout(timeout.current);
    const keyword = normalizeKeyword(value);
    const changed = keyword !== query;
    onSearchPendingChange(changed);
    if (changed) {
      timeout.current = setTimeout(() => search.current(keyword), SEARCH_DELAY_MS);
    }
  }

  return (
    <form className={styles.toolbar} onSubmit={event => {
      event.preventDefault();
      if (composing.current) return;
      clearTimeout(timeout.current);
      search.current(normalizeKeyword(event.currentTarget.elements.q.value));
    }}>
      <input
        className={styles.search}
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
      <button type="button" className={styles.register} onClick={onRegister}>
        프로젝트 등록 <span aria-hidden="true">+</span>
      </button>
      <ProjectSortDropdown value={sort} onChange={onSortChange} />
    </form>
  );
}
