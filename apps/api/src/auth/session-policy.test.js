import assert from "node:assert/strict";
import test from "node:test";

import {
  SESSION_ABSOLUTE_TIMEOUT_MS,
  SESSION_IDLE_TIMEOUT_MS,
  calculateSessionExpiresAt,
  isSessionValid,
} from "./session-policy.js";

const loginAt = new Date("2026-12-01T00:00:00.000Z");

function createSession(overrides = {}) {
  return {
    authVersion: 3,
    lastActivityAt: loginAt,
    expiresAt: calculateSessionExpiresAt(loginAt),
    ...overrides,
  };
}

test("absolute expiry is seven days after login", () => {
  assert.equal(
    calculateSessionExpiresAt(loginAt).getTime(),
    loginAt.getTime() + SESSION_ABSOLUTE_TIMEOUT_MS,
  );
});

test("accepts a session before both timeout boundaries", () => {
  const now = new Date(loginAt.getTime() + SESSION_IDLE_TIMEOUT_MS - 1);

  assert.equal(
    isSessionValid({ session: createSession(), userAuthVersion: 3, now }),
    true,
  );
});

test("rejects a session at the inactivity timeout boundary", () => {
  const now = new Date(loginAt.getTime() + SESSION_IDLE_TIMEOUT_MS);

  assert.equal(
    isSessionValid({ session: createSession(), userAuthVersion: 3, now }),
    false,
  );
});

test("rejects a session at the absolute timeout boundary", () => {
  const expiresAt = new Date("2026-12-03T00:00:00.000Z");

  assert.equal(
    isSessionValid({
      session: createSession({ expiresAt }),
      userAuthVersion: 3,
      now: expiresAt,
    }),
    false,
  );
});

test("rejects all old sessions after the user auth version changes", () => {
  assert.equal(
    isSessionValid({
      session: createSession(),
      userAuthVersion: 4,
      now: new Date(loginAt.getTime() + 1),
    }),
    false,
  );
});

test("validation does not refresh last activity", () => {
  const session = createSession();

  isSessionValid({
    session,
    userAuthVersion: 3,
    now: new Date(loginAt.getTime() + 1),
  });

  assert.equal(session.lastActivityAt, loginAt);
});

test("rejects invalid dates instead of failing open", () => {
  assert.throws(
    () => calculateSessionExpiresAt(new Date("invalid")),
    /loginAt must be a valid Date/,
  );
});
