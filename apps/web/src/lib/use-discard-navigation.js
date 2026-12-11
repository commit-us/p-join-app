"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const DISCARD_REQUEST = "pjoin:discard-navigation";

export function requestDiscardNavigation(action) {
  const event = new CustomEvent(DISCARD_REQUEST, { cancelable: true, detail: action });
  if (window.dispatchEvent(event)) void action();
}

export function useDiscardNavigation(dirty, guardKey) {
  const router = useRouter();
  const [destination, setDestination] = useState(null);
  const leaving = useRef(false);
  const cleanupTimer = useRef(null);

  useEffect(() => {
    if (!dirty) return;
    window.clearTimeout(cleanupTimer.current);

    const currentUrl = window.location.href;
    function pushGuard() {
      window.history.pushState({ ...window.history.state, [guardKey]: true }, "", currentUrl);
    }
    if (!window.history.state?.[guardKey]) pushGuard();

    function onBack(event) {
      if (leaving.current || window.location.href !== currentUrl || event.state?.[guardKey]) return;
      event.stopImmediatePropagation();
      pushGuard();
      setDestination({ back: true });
    }

    function warnOnUnload(event) {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    }

    function interceptLink(event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!link || link.origin !== location.origin || link.hasAttribute("download") ||
          (link.target && link.target !== "_self") ||
          (link.pathname === location.pathname && link.search === location.search)) return;

      event.preventDefault();
      setDestination({ href: `${link.pathname}${link.search}${link.hash}` });
    }

    function interceptAction(event) {
      if (event.defaultPrevented) return;
      event.preventDefault();
      setDestination({ action: event.detail });
    }

    window.addEventListener(DISCARD_REQUEST, interceptAction);
    window.addEventListener("popstate", onBack, true);
    window.addEventListener("beforeunload", warnOnUnload);
    document.addEventListener("click", interceptLink, true);
    return () => {
      window.removeEventListener(DISCARD_REQUEST, interceptAction);
      window.removeEventListener("popstate", onBack, true);
      window.removeEventListener("beforeunload", warnOnUnload);
      document.removeEventListener("click", interceptLink, true);
      cleanupTimer.current = window.setTimeout(() => {
        if (!leaving.current && window.location.href === currentUrl && window.history.state?.[guardKey]) {
          window.history.back();
        }
      }, 0);
    };
  }, [dirty, guardKey]);

  return {
    destination,
    dismiss: () => setDestination(null),
    replace: (href) => {
      leaving.current = true;
      router.replace(href);
    },
    leave: () => {
      if (destination.action) {
        setDestination(null);
        void destination.action();
        return;
      }
      leaving.current = true;
      if (destination.back) window.history.go(-2);
      else router.replace(destination.href);
    },
  };
}
