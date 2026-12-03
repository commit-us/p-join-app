const HOUR_IN_MS = 60 * 60 * 1000;

export const SESSION_IDLE_TIMEOUT_MS = 24 * HOUR_IN_MS;
export const SESSION_ABSOLUTE_TIMEOUT_MS = 7 * 24 * HOUR_IN_MS;

function toTimestamp(value, fieldName) {
  const timestamp = value instanceof Date ? value.getTime() : NaN;

  if (!Number.isFinite(timestamp)) {
    throw new TypeError(`${fieldName} must be a valid Date`);
  }

  return timestamp;
}

/**
 * Calculates the immutable absolute expiry stored in Session.expiresAt.
 * Idle expiry is derived separately from Session.lastActivityAt.
 */
export function calculateSessionExpiresAt(loginAt) {
  return new Date(
    toTimestamp(loginAt, "loginAt") + SESSION_ABSOLUTE_TIMEOUT_MS,
  );
}

/**
 * Checks the server-side session state without mutating lastActivityAt.
 * Callers must update activity only after an explicit user action succeeds;
 * polling and other automatic requests must not refresh a session.
 */
export function isSessionValid({ session, userAuthVersion, now = new Date() }) {
  const currentTime = toTimestamp(now, "now");
  const lastActivityAt = toTimestamp(
    session.lastActivityAt,
    "session.lastActivityAt",
  );
  const expiresAt = toTimestamp(session.expiresAt, "session.expiresAt");

  return (
    session.authVersion === userAuthVersion &&
    currentTime < expiresAt &&
    currentTime - lastActivityAt < SESSION_IDLE_TIMEOUT_MS
  );
}
