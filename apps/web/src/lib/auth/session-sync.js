export const AUTH_SESSION_CHANGE_KEY = "pjoin:session-change";

export function notifyOtherTabsOfSessionChange(change) {
  try {
    // Each write must differ so repeated logins and logouts also raise a storage event.
    window.localStorage.setItem(AUTH_SESSION_CHANGE_KEY, `${change}:${crypto.randomUUID()}`);
  } catch {
    // The session is rechecked on focus when cross-tab storage is unavailable.
  }
}
