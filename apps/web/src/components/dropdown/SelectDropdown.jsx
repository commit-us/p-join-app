"use client";

import { useEffect, useId, useRef, useState } from "react";
import styles from "./Dropdown.module.css";

export default function SelectDropdown({ id, label, options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null), trigger = useRef(null), menu = useRef(null);
  const generatedId = useId(), menuId = `${generatedId}-menu`;
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('[aria-checked="true"]')?.focus();
    function closeOutside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function closeAndFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleKeyDown(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault(); event.stopPropagation(); closeAndFocus(); return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!options.length) return;
    event.preventDefault();
    if (!open) { setOpen(true); return; }
    const buttons = [...menu.current.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return <div ref={root} className={styles.dropdown} onKeyDown={handleKeyDown}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button id={id ?? generatedId} ref={trigger} type="button" className={styles.trigger} disabled={!selected}
      aria-label={selected ? `${label}, ${selected.label}` : label} aria-haspopup="menu"
      aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((current) => !current)}>
      <span className={styles.value} title={selected?.label}>{selected?.label ?? label}</span>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="m3.5 4.5 2.5 3 2.5-3" stroke="currentColor" strokeLinecap="round"/></svg>
    </button>
    {open && <div id={menuId} ref={menu} className={`${styles.surface} ${styles.menu}`} role="menu" aria-label={label}>
      {options.map((option) => <button key={option.value} type="button" role="menuitemradio" tabIndex={-1}
        aria-checked={option.value === selected?.value} className={styles.option}
        onClick={() => { onChange(option.value); closeAndFocus(); }}>
        <span className={styles.optionLabel}>{option.label}</span>
        {option.value === selected?.value && <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      </button>)}
    </div>}
  </div>;
}
