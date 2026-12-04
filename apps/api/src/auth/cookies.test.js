import assert from "node:assert/strict";
import test from "node:test";
import {
  clearCsrfCookie,
  clearSessionCookie,
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "./cookies.js";

test("clears session and CSRF cookies with matching scopes", () => {
  const cleared = [];
  const response = { clearCookie: (name, options) => cleared.push({ name, options }) };
  const request = { secure: false };
  clearSessionCookie(request, response);
  clearCsrfCookie(request, response);
  assert.deepEqual(cleared.map(({ name }) => name), [SESSION_COOKIE_NAME, CSRF_COOKIE_NAME]);
  for (const { options } of cleared) {
    assert.equal(options.path, "/");
    assert.equal(options.sameSite, "lax");
  }
  assert.equal(cleared[0].options.httpOnly, true);
  assert.equal(cleared[1].options.httpOnly, false);
});
