"use client";

import Image from "next/image";
import { useToast } from "../../../../components/toast/ToastProvider";
import styles from "../ProjectDetail.module.css";

export default function ProjectLinkCopy({ projectId }) {
  const showToast = useToast();

  async function copyLink() {
    const url = new URL(`/project/${encodeURIComponent(projectId)}`, window.location.origin);

    try {
      await navigator.clipboard.writeText(url.href);
      showToast("링크를 복사했습니다.");
    } catch {
      showToast("링크를 복사하지 못했습니다. 주소창에서 직접 복사해 주세요.", { tone: "error" });
    }
  }

  return (
    <button
      className={`${styles.reactionButton} ${styles.copyLinkButton}`}
      type="button"
      aria-label="링크 복사"
      title="링크 복사"
      onClick={copyLink}
    >
      <Image src="/ic-copy-link.svg" width={24} height={24} alt="" unoptimized />
    </button>
  );
}
