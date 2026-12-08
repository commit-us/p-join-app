"use client";

import { useRouter } from "next/navigation";

export default function PreviousPageButton({ className, backHref = "/project", children = "이전 화면" }) {
  const router = useRouter();

  function goBack() {
    let externalReferrer = false;
    try {
      externalReferrer = Boolean(document.referrer) &&
        new URL(document.referrer).origin !== window.location.origin;
    } catch {
      externalReferrer = true;
    }
    if (window.history.length > 1 && !externalReferrer) router.back();
    else router.replace(backHref);
  }

  return <button className={className} type="button" onClick={goBack}>{children}</button>;
}
