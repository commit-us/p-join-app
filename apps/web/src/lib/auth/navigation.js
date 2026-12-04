import { safeReturnTo } from "./return-to.js";

export const AUTH_EXPIRED_EVENT = "pjoin:auth-expired";

export function isAuthEntryPath(pathname) {
  if (typeof pathname !== "string") return false;
  const normalized = pathname === "/" ? pathname : pathname.replace(/\/+$/, "");
  return normalized === "/login" || normalized === "/signup";
}

export function buildLoginHref(returnTo, { expired = false } = {}) {
  const params = new URLSearchParams();
  params.set("returnTo", safeReturnTo(returnTo));
  if (expired) params.set("reason", "expired");
  return `/login?${params.toString()}`;
}

export function notifySessionExpired() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
}
