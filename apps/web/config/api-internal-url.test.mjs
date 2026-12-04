// @vitest-environment node
import { describe, expect, test } from "vitest";
import { resolveApiInternalUrl } from "./api-internal-url.mjs";

describe("resolveApiInternalUrl", () => {
  test("uses localhost only during development", () => {
    expect(resolveApiInternalUrl({ NODE_ENV: "development" })).toBe("http://localhost:4000");
    expect(() => resolveApiInternalUrl({ NODE_ENV: "production" })).toThrow(/required/);
  });

  test("normalizes a production internal URL", () => {
    expect(resolveApiInternalUrl({
      NODE_ENV: "production",
      API_INTERNAL_URL: "https://api.internal.example/",
    })).toBe("https://api.internal.example");
  });

  test("rejects unsafe or ambiguous production destinations", () => {
    for (const value of [
      "file:///tmp/api",
      "https://user:password@api.example",
      "https://api.example?target=other",
      "http://127.0.0.1:4000",
      "not a url",
    ]) {
      expect(() => resolveApiInternalUrl({ NODE_ENV: "production", API_INTERNAL_URL: value })).toThrow();
    }
  });
});
