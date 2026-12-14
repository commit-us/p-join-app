"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "../ProjectDetail.module.css";

export default function ProjectLinkCopy({ projectId }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copyLink() {
    const url = new URL(`/project/${encodeURIComponent(projectId)}`, window.location.origin);

    try {
      await navigator.clipboard.writeText(url.href);
      setCopyFailed(false);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopyFailed(false), 2600);
    }
  }

  return (
    <span className={styles.copyLinkWrap}>
      {(copied || copyFailed) && <span className={styles.copyLinkFeedback} role="status">
        {copied ? "링크를 복사했습니다" : "복사하지 못했습니다"}
      </span>}
      <button
        className={`${styles.reactionButton} ${styles.copyLinkButton}`}
        type="button"
        aria-label="링크 복사"
        title="링크 복사"
        onClick={copyLink}
      >
        <Image src="/ic-copy-link.svg" width={24} height={24} alt="" unoptimized />
      </button>
    </span>
  );
}
