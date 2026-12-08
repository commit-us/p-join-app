import { describe, expect, test } from "vitest";
import { ApiClientError } from "./client.js";
import { classifyPageError, PAGE_ERROR_KIND, pageErrorStatus } from "./page-error.js";

describe("classifyPageError", () => {
  test.each([
    [new ApiClientError(401, "UNAUTHENTICATED", "expired"), PAGE_ERROR_KIND.UNAUTHENTICATED],
    [new ApiClientError(403, "FORBIDDEN", "forbidden"), PAGE_ERROR_KIND.FORBIDDEN],
    [new ApiClientError(404, "PROJECT_NOT_FOUND", "missing"), PAGE_ERROR_KIND.NOT_FOUND],
    [new ApiClientError(400, "INVALID_PROJECT_ID", "invalid"), PAGE_ERROR_KIND.NOT_FOUND],
    [new ApiClientError(503, "SERVICE_UNAVAILABLE", "retry"), PAGE_ERROR_KIND.TEMPORARY],
    [new ApiClientError(0, "NETWORK_ERROR", "offline"), PAGE_ERROR_KIND.NETWORK],
    [new ApiClientError(200, "INVALID_RESPONSE", "malformed"), PAGE_ERROR_KIND.INVALID_RESPONSE],
  ])("classifies %s", (error, expected) => {
    expect(classifyPageError(error)).toBe(expected);
  });

  test("does not mistake a credential failure for an expired session", () => {
    expect(classifyPageError(new ApiClientError(401, "INVALID_CREDENTIALS", "invalid")))
      .toBe(PAGE_ERROR_KIND.UNEXPECTED);
    expect(pageErrorStatus(new ApiClientError(401, "INVALID_CREDENTIALS", "invalid")))
      .toBe("401");
  });

  test("uses the server status for temporary 5xx errors", () => {
    const error = new ApiClientError(500, "INTERNAL_SERVER_ERROR", "failed");
    expect(pageErrorStatus(error)).toBe("500");
    expect(pageErrorStatus(new ApiClientError(0, "NETWORK_ERROR", "offline"))).toBe("연결 오류");
    expect(pageErrorStatus(new ApiClientError(200, "INVALID_RESPONSE", "malformed")))
      .toBe("응답 오류");
    expect(pageErrorStatus(new Error("unexpected"))).toBe("오류");
  });
});
