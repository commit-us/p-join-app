const AUTHENTICATED_MARKER = "pjoin:authenticated";

function storage() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function markAuthenticated() {
  try {
    storage()?.setItem(AUTHENTICATED_MARKER, "true");
  } catch {
    // The marker only improves the expired-session message. Authentication
    // must still succeed when the browser blocks session storage.
  }
}

export function clearAuthenticated() {
  try {
    storage()?.removeItem(AUTHENTICATED_MARKER);
  } catch {
    // Authentication state is server-owned; this marker only controls messaging.
  }
}

export function wasAuthenticated() {
  try {
    return storage()?.getItem(AUTHENTICATED_MARKER) === "true";
  } catch {
    return false;
  }
}
