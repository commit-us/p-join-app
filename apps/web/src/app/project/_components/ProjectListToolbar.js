import { useEffect, useRef } from "react";
import { PROJECT_LIST_REENTRY_EVENT } from "../../../lib/navigation/project-list-navigation";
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
    function setSearchInput(value) {
      clearTimeout(timeout.current);
      composing.current = false;
      if (searchInput.current) searchInput.current.value = value;
      onSearchPendingChange(false);
    }

    function restoreSearch() {
      const params = new URLSearchParams(window.location.search);
      setSearchInput(params.get("q") ?? "");
    }

    function clearSearch() {
      setSearchInput("");
    }

    window.addEventListener("popstate", restoreSearch);
    window.addEventListener(PROJECT_LIST_REENTRY_EVENT, clearSearch);
    return () => {
      window.removeEventListener("popstate", restoreSearch);
      window.removeEventListener(PROJECT_LIST_REENTRY_EVENT, clearSearch);
      clearTimeout(timeout.current);
    };
  }, [onSearchPendingChange]);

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
        aria-label="프로젝트명 또는 기술 스택 검색"
        placeholder="프로젝트명 또는 기술 스택 검색"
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
