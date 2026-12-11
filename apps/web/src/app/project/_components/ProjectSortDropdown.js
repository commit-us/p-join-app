import { useEffect, useId, useRef, useState } from "react";
import styles from "./ProjectSortDropdown.module.css";

const options = [
  { value: "createdAt_desc", label: "최신순" },
  { value: "likeCount_desc", label: "좋아요순" },
];

export default function ProjectSortDropdown({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const menuId = useId();
  const selected = options.find(option => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    menu.current.querySelector('[aria-checked="true"]')?.focus();
    function closeOutside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleKeyDown(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeAndFocusTrigger();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!open) {
      setOpen(true);
      return;
    }
    const buttons = Array.from(menu.current.querySelectorAll("button"));
    const index = buttons.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  }

  return (
    <div ref={root} className={styles.dropdown} onKeyDown={handleKeyDown}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={trigger} className={styles.trigger} type="button"
        aria-label={`프로젝트 정렬, ${selected.label}`} aria-haspopup="menu"
        aria-expanded={open} aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(current => !current)}>
        {selected.label}
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="m3.5 4.5 2.5 3 2.5-3" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div id={menuId} ref={menu} className={styles.menu} role="menu" aria-label="프로젝트 정렬">
          {options.map(option => (
            <button key={option.value} type="button" role="menuitemradio" tabIndex={-1}
              aria-checked={option.value === selected.value} className={styles.option}
              onClick={() => { onChange(option.value); closeAndFocusTrigger(); }}>
              {option.label}
              {option.value === selected.value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
