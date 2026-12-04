import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation.js";

const mocks = vi.hoisted(() => ({ pathname: "/project/123", replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace }),
}));

import AuthBoundary from "./auth-boundary";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("AuthBoundary", () => {
  test("redirects expired protected requests with the current destination", () => {
    mocks.pathname = "/project/123";
    window.history.replaceState({}, "", "/project/123?tab=issues#open");
    render(<AuthBoundary><p>content</p></AuthBoundary>);
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    const href = mocks.replace.mock.calls[0][0];
    const url = new URL(href, "https://pjoin.local");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/project/123?tab=issues#open");
  });

  test("does not redirect again from an authentication page", () => {
    mocks.pathname = "/login";
    render(<AuthBoundary><p>content</p></AuthBoundary>);
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
