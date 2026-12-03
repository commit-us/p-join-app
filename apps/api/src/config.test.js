import assert from "node:assert/strict";
import test from "node:test";
import { parseTrustProxy } from "./config.js";

test("parses TRUST_PROXY booleans and hop counts without string coercion", () => {
  assert.equal(parseTrustProxy(undefined), undefined);
  assert.equal(parseTrustProxy(""), undefined);
  assert.equal(parseTrustProxy(" true "), true);
  assert.equal(parseTrustProxy("false"), false);
  assert.equal(parseTrustProxy("0"), 0);
  assert.equal(parseTrustProxy("2"), 2);
});

test("rejects unsupported TRUST_PROXY values", () => {
  assert.throws(() => parseTrustProxy("yes"), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy("-1"), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy("1.5"), /TRUST_PROXY/);
});
