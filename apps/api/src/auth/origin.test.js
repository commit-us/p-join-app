import assert from "node:assert/strict";
import test from "node:test";
import { corsAndOrigin } from "./origin.js";

function responseCapture() {
  return { headers: {}, set(name, value) { this.headers[name] = value; } };
}

test("allows configured credential origins and rejects missing Origin on mutations", () => {
  const response = responseCapture();
  let error;
  corsAndOrigin({ method: "POST", get: () => "http://localhost:3000" }, response,
    (nextError) => { error = nextError; });
  assert.equal(error, undefined);
  assert.equal(response.headers["Access-Control-Allow-Origin"], "http://localhost:3000");
  assert.equal(response.headers["Access-Control-Allow-Credentials"], "true");

  corsAndOrigin({ method: "POST", get: () => undefined }, response,
    (nextError) => { error = nextError; });
  assert.equal(error.code, "INVALID_ORIGIN");
});
