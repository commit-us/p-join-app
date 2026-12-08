const CURRENT_PATH_KEY = "pjoin:navigation-current";
const PREVIOUS_PATH_KEY = "pjoin:navigation-previous";

function isSafeInternalPath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return false;
  try {
    const url = new URL(value, "https://pjoin.local");
    return url.origin === "https://pjoin.local" && !decodeURIComponent(url.pathname).includes("\\");
  } catch {
    return false;
  }
}

export function recordInternalPath(storage, path) {
  if (!storage || !isSafeInternalPath(path)) return;
  const current = storage.getItem(CURRENT_PATH_KEY);
  if (current === path) return;
  if (isSafeInternalPath(current)) storage.setItem(PREVIOUS_PATH_KEY, current);
  else storage.removeItem(PREVIOUS_PATH_KEY);
  storage.setItem(CURRENT_PATH_KEY, path);
}

export function initializeInternalHistory(storage, path, { continueSession = false } = {}) {
  if (!storage) return;
  if (!continueSession) {
    storage.removeItem(CURRENT_PATH_KEY);
    storage.removeItem(PREVIOUS_PATH_KEY);
  }
  recordInternalPath(storage, path);
}

export function readPreviousInternalPath(storage) {
  if (!storage) return null;
  const previous = storage.getItem(PREVIOUS_PATH_KEY);
  return isSafeInternalPath(previous) ? previous : null;
}
