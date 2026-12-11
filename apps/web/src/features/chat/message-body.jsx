"use client";

import { useState } from "react";
import styles from "./message-body.module.css";

function inline(text) {
  const parts = [], pattern = /(``[^\n]+?``|`[^`\n]+`|\*\*[^*\n]+\*\*|https?:\/\/[^\s<>"`]+)/g;
  let previous = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(previous, match.index));
    const token = match[0], key = match.index;
    if (token.startsWith("`")) {
      const width = token.startsWith("``") ? 2 : 1;
      parts.push(<code key={key} className={styles.inline}>{token.slice(width, -width)}</code>);
    } else if (token.startsWith("**")) parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else {
      // Only explicit HTTP(S) URLs are links. Raw HTML always remains text.
      const url = token.replace(/[.,!?;:。]+$/, "");
      parts.push(<a key={key} href={url} target="_blank" rel="noopener noreferrer">{url}</a>, token.slice(url.length));
    }
    previous = match.index + token.length;
  }
  parts.push(text.slice(previous));
  return parts;
}

function blocks(body) {
  const result = [], text = [];
  let fence = null, code = [];
  function flush() {
    if (text.length) result.push({ text: text.splice(0).join("\n") });
  }
  for (const line of body.replaceAll("\r\n", "\n").split("\n")) {
    if (fence) {
      if (new RegExp(`^ {0,3}\x60{${fence.width},}[ \\t]*$`).test(line)) {
        result.push({ code: code.join("\n"), language: fence.language });
        fence = null; code = [];
      } else code.push(line);
    } else {
      const match = /^ {0,3}(`{3,})([\w.+-]*)[ \t]*$/.exec(line);
      if (match) { flush(); fence = { width: match[1].length, language: match[2] || "text" }; }
      else text.push(line);
    }
  }
  if (fence) result.push({ code: code.join("\n"), language: fence.language });
  flush();
  return result;
}

function CodeBlock({ code, language }) {
  const [notice, setNotice] = useState("");
  return <div className={styles.block}>
    <div className={styles.toolbar}><span>{language}</span>
      <button type="button" aria-label={`${language} 코드 복사`} onClick={async () => {
        try { await navigator.clipboard.writeText(code); setNotice("복사됨"); }
        catch { setNotice("복사 실패: 코드를 선택해 복사하세요"); }
      }}>복사</button>
    </div>
    <pre tabIndex={0} aria-label={`${language} 코드`}><code>{code}</code></pre>
    {notice && <span className={styles.notice} role="status">{notice}</span>}
  </div>;
}

// A deliberately small text renderer: no HTML parsing, scripts, or remote images.
export default function MessageBody({ body }) {
  return <div className={styles.content}>{blocks(body).map((block, index) =>
    block.code !== undefined ? <CodeBlock key={index} {...block} />
      : <p key={index}>{inline(block.text)}</p>)}</div>;
}
