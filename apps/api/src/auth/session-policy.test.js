import assert from "node:assert/strict";
import test from "node:test";

import {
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
  assert.equal(calculateSessionExpiresAt(loginAt).toISOString(), "2026-12-08T00:00:00.000Z");
});

test("accepts a session one millisecond before 24 hours of inactivity", () => {
  assert.equal(
    isSessionValid({
      session: createSession(),
      userAuthVersion: 3,
      now: new Date("2026-12-01T23:59:59.999Z"),
    }),
    true,
  );
});

test("rejects a session at exactly 24 hours of inactivity", () => {
  assert.equal(
    isSessionValid({
      session: createSession(),
      userAuthVersion: 3,
      now: new Date("2026-12-02T00:00:00.000Z"),
    }),
    false,
  );
});

test("accepts a recently active session one millisecond before seven days", () => {
  assert.equal(
    isSessionValid({
      session: createSession({
        lastActivityAt: new Date("2026-12-07T23:00:00.000Z"),
      }),
      userAuthVersion: 3,
      now: new Date("2026-12-07T23:59:59.999Z"),
    }),
    true,
  );
});

test("rejects a recently active session at exactly seven days", () => {
  assert.equal(
    isSessionValid({
      session: createSession({
        lastActivityAt: new Date("2026-12-07T23:00:00.000Z"),
      }),
      userAuthVersion: 3,
      now: new Date("2026-12-08T00:00:00.000Z"),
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
