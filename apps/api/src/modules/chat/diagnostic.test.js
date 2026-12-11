import test from "node:test";
import assert from "node:assert/strict";
import { safeDatabaseDiagnostic } from "./test-support/diagnostic.js";

test("P2010 reports SQLSTATE and safe SQL message without query details or personal values", () => {
  const diagnostic = safeDatabaseDiagnostic({ code: "P2010", message: "secret body and token",
    meta: { code: "40001", message: "could not serialize access due to concurrent update",
      detail: "secret body and token", params: ["secret"], driverAdapterError: { cause: {
        originalCode: "40001", originalMessage: "could not serialize access due to concurrent update",
      } } } });
  assert.deepEqual(diagnostic, { code: "P2010", sqlStates: ["40001"], messages: ["could not serialize access due to concurrent update"] });
  assert.equal(JSON.stringify(diagnostic).includes("secret"), false);
});
test("assertion diagnostics distinguish numeric counts without logging arbitrary values", () => {
  const mismatch = Object.assign(new Error("secret body"), { code: "ERR_ASSERTION", operator: "strictEqual", actual: 1, expected: 2 });
  assert.deepEqual(safeDatabaseDiagnostic(mismatch).assertion, { operator: "strictEqual", actual: 1, expected: 2 });
  mismatch.actual = "secret token";
  assert.equal(safeDatabaseDiagnostic(mismatch).assertion.actual, "omitted");
  assert.equal(JSON.stringify(safeDatabaseDiagnostic(mismatch)).includes("secret"), false);
});
