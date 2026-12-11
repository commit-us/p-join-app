"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ProjectIcon } from "./ProjectLayout";
import { searchTechStacks } from "./project-api";
import styles from "./project-management.module.css";

const LIMIT = 10;

export default function TechStackPicker({
  value, onChange, disabled, requiredForProject, error,
  inputId = "project-tech-stack", overlay = false, searchLabel,
}) {
  const [search, setSearch] = useState("");
  const [keyword, setKeyword] = useState("");
  const [open, setOpen] = useState(false);
  const trimmed = search.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(trimmed), 180);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const shouldSearch = open && Boolean(trimmed) && !disabled;
  const query = useQuery({
    queryKey: ["project-tech-stacks", keyword],
    queryFn: ({ signal }) => searchTechStacks(keyword, signal),
    enabled: shouldSearch && keyword === trimmed,
  });

  function select(stack) {
    if (value.length >= LIMIT || value.some(({ techStackId }) => techStackId === stack.techStackId)) return;
    onChange([...value, { techStackId: stack.techStackId, name: stack.name }]);
    setSearch("");
    setOpen(false);
    document.getElementById(inputId)?.focus();
  }

  return (
    <div
      className={styles.field}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          document.getElementById(inputId)?.focus();
        }
      }}
    >
      {!searchLabel && <label htmlFor={inputId}>{requiredForProject ? "필요 기술 스택" : "기술 스택"}</label>}
      <div className={overlay ? styles.searchAnchor : styles.searchGroup}>
        <div className={styles.search}>
          <ProjectIcon name="search" size={18} />
          <input
            id={inputId}
            type="search"
            value={search}
            autoComplete="off"
            aria-label={searchLabel}
            placeholder="기술 스택을 검색하세요"
            disabled={disabled || value.length >= LIMIT}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${inputId}-error` : undefined}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setSearch(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </div>
        {shouldSearch && (
          <div className={overlay ? `${styles.results} ${styles.overlayResults}` : styles.results} aria-label="기술 스택 검색 결과">
            {keyword !== trimmed || query.isPending ? <p role="status">검색 중…</p> : null}
            {keyword === trimmed && query.isError && (
              <div className={styles.searchError}>
                <p role="alert">기술 스택을 불러오지 못했습니다.</p>
                <button type="button" onClick={() => query.refetch()}>다시 시도</button>
              </div>
            )}
            {keyword === trimmed && query.isSuccess && (
              query.data.length ? (
                <ul>
                  {query.data.map((stack) => {
                    const selected = value.some(({ techStackId }) => techStackId === stack.techStackId);
                    return (
                      <li key={stack.techStackId}>
                        <button type="button" disabled={selected} onClick={() => select(stack)}>
                          <span>{stack.name}</span>
                          {selected && <small>선택됨</small>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p role="status">검색 결과가 없습니다.</p>
            )}
          </div>
        )}
      </div>
      {Boolean(value.length) && (
        <ul className={styles.chips} aria-label="선택한 기술 스택">
          {value.map(({ techStackId, name }) => (
            <li key={techStackId}>
              <button
                type="button"
                aria-label={`${name} 제거`}
                onClick={() => onChange(value.filter((stack) => stack.techStackId !== techStackId))}
                disabled={disabled}
              >
                {name}<span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length === LIMIT && <p className={styles.muted}>기술 스택은 최대 10개까지 선택할 수 있습니다.</p>}
      {error && <p id={`${inputId}-error`} className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
