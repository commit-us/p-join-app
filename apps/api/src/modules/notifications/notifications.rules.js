// Expiry is exclusive: an alert stops being visible at its expiration instant.
export function isVisible(notification, now) {
  return notification.expiresAt === null || notification.expiresAt === undefined || notification.expiresAt > now;
}

// Persist with a conditional update (readAt IS NULL) to preserve this behavior
// when multiple requests arrive at once.
export function markRead(notification, now) {
  return { ...notification, readAt: notification.readAt ?? now };
}
