"use client";

import { useRef, useState } from "react";
import styles from "./chat-composer.module.css";

const emojis = ["😀", "😊", "👍", "🙌", "🎉", "🔥", "✅", "❤️", "👀", "💡", "🙏", "🚀"];

export default function ChatComposer({ draft, onChange, onSend, disabled, sendDisabled, sending, readOnly, ComposerTools, applicationId,
  onFiles, files = [], onRemoveFile, uploading = false }) {
  const input = useRef(null);
  const fileInput = useRef(null);
  const [menu, setMenu] = useState(null);
  function insert(before, fallback = "", after = "", replaceSelection = false) {
    const el = input.current, start = el?.selectionStart ?? draft.length, end = el?.selectionEnd ?? draft.length;
    const selected = replaceSelection ? fallback : draft.slice(start, end) || fallback;
    onChange(draft.slice(0, start) + before + selected + after + draft.slice(end));
    setMenu(null);
    requestAnimationFrame(() => {
      el?.focus();
      const beginning = start + before.length;
      el?.setSelectionRange(replaceSelection ? beginning + selected.length : beginning, beginning + selected.length);
    });
  }
  function code(block) {
    const start = input.current?.selectionStart ?? draft.length;
    const newline = start > 0 && draft[start - 1] !== "\n" ? "\n" : "";
    insert(block ? newline + "```js\n" : "`", block ? 'const message = "hello";' : "code", block ? "\n```\n" : "`");
  }
  return <form className={styles.composer} onSubmit={onSend} onKeyDown={(event) => {
    if (event.key === "Escape" && menu) { event.stopPropagation(); setMenu(null); input.current?.focus(); }
  }}>
    {files.length > 0 && <ul className={styles.files} aria-label="전송할 첨부파일">
      {files.map((file) => <li key={file.id}><span>{file.name}</span><button type="button" disabled={disabled || uploading}
        aria-label={`${file.name} 첨부 취소`} onClick={() => onRemoveFile(file.id)}>×</button></li>)}
    </ul>}
    {uploading && <p role="status">파일 업로드 중…</p>}
    <input type="file" multiple ref={fileInput} className={styles.visuallyHidden} aria-label="첨부파일 선택" tabIndex={-1}
      disabled={disabled || uploading || !onFiles || files.length >= 5}
      accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.md,.csv,.json,.yaml,.yml,.xml,.log,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.h,.cs,.go,.rs,.sql,.css,.html,.sh,.ps1,.toml,.ini,.env,.vue,.svelte,.zip"
      onChange={(event) => { const selected = [...event.target.files]; event.target.value = ""; onFiles?.(selected); }} />
    <label className={styles.visuallyHidden} htmlFor="pjoin-chat-input">메시지</label>
    <textarea ref={input} id="pjoin-chat-input" rows={2} value={draft} disabled={disabled}
      placeholder={readOnly ? "현재 대화는 읽기 전용입니다" : "메시지를 입력하세요."}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          if (!disabled && !sendDisabled && !sending) onSend();
        }
      }} />
    <div className={styles.actions}>
      <div className={styles.left}>
        {ComposerTools ? <ComposerTools applicationId={applicationId} disabled={disabled} draft={draft} onDraftChange={onChange} />
          : <button type="button" className={styles.icon} disabled={disabled || uploading || !onFiles || files.length >= 5}
            onClick={() => fileInput.current?.click()} aria-label="사진·파일 첨부" title="이미지·PDF·텍스트·코드·ZIP: 파일당 50MB, 최대 5개">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9M6 15l8-8" /></svg>
          </button>}
        <div className={styles.menuAnchor}>
          <button type="button" className={styles.icon} disabled={disabled} aria-label="이모지 선택" aria-expanded={!disabled && menu === "emoji"}
            onClick={() => setMenu(menu === "emoji" ? null : "emoji")}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M8 14s1 3 4 3 4-3 4-3M9 9h.01M15 9h.01" /></svg>
          </button>
          {!disabled && menu === "emoji" && <div className={styles.emojiPicker} role="group" aria-label="이모지 목록">
            {emojis.map((emoji) => <button type="button" key={emoji} aria-label={`${emoji} 삽입`} onClick={() => insert("", emoji, "", true)}>{emoji}</button>)}
          </div>}
        </div>
        <div className={styles.menuAnchor}>
          <button type="button" className={styles.icon} disabled={disabled} aria-label="코드 서식" aria-expanded={!disabled && menu === "code"}
            onClick={() => setMenu(menu === "code" ? null : "code")}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-12-2 18" /></svg>
          </button>
          {!disabled && menu === "code" && <div className={styles.formatPicker} role="group" aria-label="메시지 서식">
            <button type="button" onClick={() => code(false)}>인라인 코드</button>
            <button type="button" onClick={() => code(true)}>코드 블록</button>
            <small>Enter 전송 · Shift+Enter 줄바꿈</small>
          </div>}
        </div>
      </div>
      <button className={styles.send} type="submit" disabled={sendDisabled} aria-label={sending ? "전송 중…" : "보내기"} title="보내기 (Enter, Shift+Enter 줄바꿈)">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
      </button>
    </div>
  </form>;
}
