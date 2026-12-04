import assert from "node:assert/strict";
import test from "node:test";
import { createCsrfProtection } from "./csrf.js";

const { issueCsrfToken, requireCsrf } = createCsrfProtection({});

function responseCapture() {
  return {
    token: null,
    cookie(_name, token) { this.token = token; },
  };
}

function requestFor(token, auth) {
  return {
    auth,
    method: "POST",
    headers: { cookie: `pjoin_csrf=${encodeURIComponent(token)}` },
    get(name) { return name.toLowerCase() === "x-csrf-token" ? token : undefined; },
  };
}

test("accepts a signed anonymous CSRF double-submit token", () => {
  const response = responseCapture();
  const request = { secure: false };
  const token = issueCsrfToken(request, response);
  assert.equal(response.token, token);
  let passed = false;
  requireCsrf(requestFor(token), response, () => { passed = true; });
  assert.equal(passed, true);
});

test("binds an authenticated CSRF token to its session", () => {
  const response = responseCapture();
  const token = issueCsrfToken({ secure: false }, response, "session-a");
  assert.doesNotMatch(token, /session-a/);
  assert.doesNotThrow(() => requireCsrf(requestFor(token, { sessionId: "session-a" }), response, () => {}));
  assert.throws(
    () => requireCsrf(requestFor(token, { sessionId: "session-b" })),
    (error) => error.code === "INVALID_CSRF_TOKEN",
  );
});

test("rejects missing and tampered CSRF tokens", () => {
  assert.throws(
    () => requireCsrf({ headers: {}, get() {} }),
    (error) => error.code === "INVALID_CSRF_TOKEN",
  );
  const response = responseCapture();
  const token = issueCsrfToken({ secure: false }, response);
  const lastCharacter = token.endsWith("a") ? "b" : "a";
  const request = requestFor(`${token.slice(0, -1)}${lastCharacter}`);
  assert.throws(() => requireCsrf(request), (error) => error.code === "INVALID_CSRF_TOKEN");
});

test("requires a deployment-specific CSRF secret for production and HTTPS previews", () => {
  for (const config of [{ NODE_ENV: "production" }, { COOKIE_SECURE: "true" }]) {
    for (const secret of [undefined, "too-short", "replace-with-at-least-32-random-bytes"]) {
      assert.throws(() => createCsrfProtection({ ...config, CSRF_SECRET: secret }), /CSRF_SECRET/);
    }
    assert.doesNotThrow(() => createCsrfProtection({ ...config, CSRF_SECRET: "x".repeat(32) }));
  }
});
