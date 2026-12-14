import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../lib/api/client.js";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation.js";
import { AUTH_SESSION_CHANGE_KEY } from "../lib/auth/session-sync.js";

const mocks = vi.hoisted(() => ({
  clearAuthenticated: vi.fn(),
  getCurrentUser: vi.fn(),
  markAuthenticated: vi.fn(),
  pathname: "/dashboard",
  router: { replace: vi.fn() },
  searchParams: new URLSearchParams(),
  wasAuthenticated: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => mocks.router,
  useSearchParams: () => mocks.searchParams,
}));
vi.mock("../lib/auth/client", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("../lib/auth/session-state", () => ({
  clearAuthenticated: mocks.clearAuthenticated,
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));

import AuthRouteGuard from "./AuthRouteGuard";
import { AuthSessionCacheBridge } from "./auth-session";
import QueryProvider from "../providers/QueryProvider";

function protectedScreen() {
  return (
    <QueryProvider>
      <AuthSessionCacheBridge />
      <AuthRouteGuard><p>private content</p></AuthRouteGuard>
    </QueryProvider>
  );
}

function renderGuard() {
  return render(protectedScreen());
}

beforeEach(() => {
  window.history.replaceState({}, "", "/dashboard");
  mocks.pathname = "/dashboard";
  mocks.searchParams = new URLSearchParams();
  mocks.wasAuthenticated.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AuthRouteGuard", () => {
  test("reuses the shared session query for protected content", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    renderGuard();

    expect(await screen.findByText("private content")).toBeTruthy();
    expect(mocks.getCurrentUser).toHaveBeenCalledOnce();
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
  });

  test("redirects an expired session while preserving the destination", async () => {
    window.history.replaceState({}, "", "/dashboard?tab=profile#activity");
    mocks.searchParams = new URLSearchParams("tab=profile");
    mocks.getCurrentUser.mockRejectedValue(
      new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    );
    renderGuard();

    await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenCalledOnce());
    const url = new URL(mocks.router.replace.mock.calls[0][0], "https://pjoin.local");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/dashboard?tab=profile#activity");
    expect(screen.queryByText("private content")).toBeNull();
  });

  test("keeps the user on the page during a 503 and supports retry", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser
      .mockRejectedValueOnce(new ApiClientError(503, "SERVICE_UNAVAILABLE", "unavailable"))
      .mockResolvedValueOnce({ data: { id: "user-1" } });
    renderGuard();

    expect(await screen.findByText("일시적으로 세션을 확인할 수 없습니다")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("private content")).toBeTruthy();
  });

  test("verifies the session before rendering a different protected page", async () => {
    mocks.getCurrentUser.mockImplementation(async () => {
      if (mocks.pathname === "/admin/project") throw new ApiClientError(503, "SERVICE_UNAVAILABLE", "unavailable");
      return { data: { id: "user-1" } };
    });
    const view = renderGuard();
    expect(await screen.findByText("private content")).toBeTruthy();

    mocks.pathname = "/admin/project";
    view.rerender(protectedScreen());
    expect(screen.queryByText("private content")).toBeNull();
    expect(await screen.findByText("일시적으로 세션을 확인할 수 없습니다")).toBeTruthy();
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  test("returns to the project list after another tab signs out", async () => {
    mocks.getCurrentUser
      .mockResolvedValueOnce({ data: { id: "user-1" } })
      .mockRejectedValueOnce(new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
    renderGuard();
    expect(await screen.findByText("private content")).toBeTruthy();

    window.dispatchEvent(new StorageEvent("storage", {
      key: AUTH_SESSION_CHANGE_KEY, newValue: "signed-out:another-tab",
    }));

    await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith("/project"));
    expect(screen.queryByText("private content")).toBeNull();
  });

  test("redirects when another authenticated request reports an expired session", async () => {
    mocks.getCurrentUser
      .mockResolvedValueOnce({ data: { id: "user-1" } })
      .mockRejectedValueOnce(new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
    renderGuard();
    expect(await screen.findByText("private content")).toBeTruthy();

    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));

    await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenCalledOnce());
    const url = new URL(mocks.router.replace.mock.calls[0][0], "https://pjoin.local");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/dashboard");
  });
});
