import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../errors.js";
import { errorHandler } from "./error-handler.js";

function responseCapture() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  };
}

test("does not expose unexpected errors in the response or logs", (context) => {
  const response = responseCapture();
  const log = context.mock.method(console, "error", () => {});
  const error = Object.assign(new Error("sensitive database detail"), { code: "P2025", status: 404 });
  errorHandler(error, {}, response);
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: { code: "INTERNAL_SERVER_ERROR", message: "서버에서 오류가 발생했습니다." },
  });
  assert.deepEqual(log.mock.calls[0].arguments, [
    "API 서버 오류", { status: 500, code: "INTERNAL_SERVER_ERROR" },
  ]);
});

test("preserves intentional public service errors", () => {
  const response = responseCapture();
  errorHandler(ApiError.fromCode("SERVICE_UNAVAILABLE", "세션을 확인할 수 없습니다."), {}, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.error.code, "SERVICE_UNAVAILABLE");
});

test("includes an optional field without changing the error envelope", () => {
  const response = responseCapture();
  errorHandler(ApiError.fromCode("INVALID_INPUT", "이메일을 확인해 주세요.", {
    field: "email",
  }), {}, response);
  assert.deepEqual(response.body, {
    error: { code: "INVALID_INPUT", message: "이메일을 확인해 주세요.", field: "email" },
  });
});

test("uses the default message registered for a code", () => {
  const response = responseCapture();
  errorHandler(ApiError.fromCode("INVALID_PROJECT_ID"), {}, response);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: { code: "INVALID_PROJECT_ID", message: "프로젝트 ID 형식이 올바르지 않습니다." },
  });
});

test("uses the message supplied for a domain validation error", () => {
  const response = responseCapture();
  const message = "limit은 1 이상 50 이하의 정수여야 합니다.";
  errorHandler(ApiError.fromCode("INVALID_LIMIT", message), {}, response);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: { code: "INVALID_LIMIT", message } });
});
