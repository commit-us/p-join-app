import { describe, expect, test } from "vitest";
import { buildLoginHref, isAuthEntryPath } from "./navigation.js";

describe("authentication navigation", () => {
  test("recognizes authentication pages after normalizing trailing slashes", () => {
    expect(isAuthEntryPath("/login/")).toBe(true);
    expect(isAuthEntryPath("/signup///")).toBe(true);
    expect(isAuthEntryPath("/dashboard")).toBe(false);
  });

  test("builds an expired-session login URL with a safe return destination", () => {
    const href = buildLoginHref("/project/123?tab=issues#open", { expired: true });
    const url = new URL(href, "https://pjoin.local");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/project/123?tab=issues#open");
  });
});
