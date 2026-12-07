import { describe, expect, test } from "vitest";
import { DEFAULT_AUTH_DESTINATION, safeReturnTo } from "./return-to.js";

describe("safeReturnTo", () => {
  test("uses the dashboard when no return destination is provided", () => {
    expect(safeReturnTo(null)).toBe(DEFAULT_AUTH_DESTINATION);
  });

  test("keeps a local path with its query and hash", () => {
    expect(safeReturnTo("/project/123?tab=issues#open")).toBe("/project/123?tab=issues#open");
  });

  test("rejects external destinations and slash variants", () => {
    for (const value of [
      "//example.com/path",
      "/\\example.com/path",
      "/%2f%2fexample.com/path",
      "///example.com/path",
      "https://example.com/path",
      "javascript:alert(1)",
    ]) {
      expect(safeReturnTo(value)).toBe(DEFAULT_AUTH_DESTINATION);
    }
  });

  test("rejects authentication entry pages with trailing slashes, queries, and hashes", () => {
    for (const value of [
      "/login",
      "/login/",
      "/login/?reason=expired",
      "/signup",
      "/signup/",
      "/signup/#form",
    ]) {
      expect(safeReturnTo(value)).toBe(DEFAULT_AUTH_DESTINATION);
    }
  });
});
