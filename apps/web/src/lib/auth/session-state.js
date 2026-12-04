const AUTHENTICATED_MARKER = "pjoin:authenticated";

function storage() {
  return typeof window === "undefined" ? null : window.sessionStorage;
}

export function markAuthenticated() {
  storage()?.setItem(AUTHENTICATED_MARKER, "true");
}

export function wasAuthenticated() {
  return storage()?.getItem(AUTHENTICATED_MARKER) === "true";
}
