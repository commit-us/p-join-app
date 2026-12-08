"use client";

import { useRouter } from "next/navigation";
import { readPreviousInternalPath } from "../lib/navigation/internal-history";

export default function PreviousPageButton({ className, backHref = "/project", children = "이전 화면" }) {
  const router = useRouter();

  function goBack() {
    router.replace(readPreviousInternalPath(window.sessionStorage) ?? backHref);
  }

  return <button className={className} type="button" onClick={goBack}>{children}</button>;
}
