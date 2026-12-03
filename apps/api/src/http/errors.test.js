import assert from "node:assert/strict";
import test from "node:test";
import { AppError, sendError } from "./errors.js";

function responseCapture() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  };
}

test("does not expose database error codes or messages", () => {
  const response = responseCapture();
  sendError(response, Object.assign(new Error("sensitive database detail"), { code: "P2025" }));
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: { code: "INTERNAL_SERVER_ERROR", message: "요청을 처리할 수 없습니다." },
  });
});

test("preserves intentional public service errors", () => {
  const response = responseCapture();
  sendError(response, new AppError(503, "SERVICE_UNAVAILABLE", "세션을 확인할 수 없습니다."));
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.error.code, "SERVICE_UNAVAILABLE");
});

test("includes an optional field without changing the error envelope", () => {
  const response = responseCapture();
  sendError(response, new AppError(400, "INVALID_INPUT", "이메일을 확인해 주세요.", {
    field: "email",
  }));
  assert.deepEqual(response.body, {
    error: { code: "INVALID_INPUT", message: "이메일을 확인해 주세요.", field: "email" },
  });
});
