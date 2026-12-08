import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  markAuthenticated: vi.fn(),
  router: { replace: vi.fn() },
  wasAuthenticated: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("../lib/auth/client", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("../lib/auth/session-state", () => ({
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));

import RequireAuthentication from "./require-authentication";
import { AuthSessionProvider } from "./auth-session";

function renderGuard() {
  return render(
    <AuthSessionProvider>
      <RequireAuthentication><p>private content</p></RequireAuthentication>
    </AuthSessionProvider>,
  );
}

beforeEach(() => {
  window.history.replaceState({}, "", "/dashboard");
  mocks.wasAuthenticated.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RequireAuthentication", () => {
  test("reuses the provider's single session check for protected content", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    renderGuard();

    expect(await screen.findByText("private content")).toBeTruthy();
    expect(mocks.getCurrentUser).toHaveBeenCalledOnce();
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
  });

  test("shows an expired-session state and preserves the destination when login is chosen", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser.mockRejectedValue(
      new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    );
    renderGuard();

    expect(await screen.findByRole("heading", { name: "로그인이 만료되었습니다" })).toBeTruthy();
    expect(mocks.router.replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "로그인" }));
    const url = new URL(mocks.router.replace.mock.calls[0][0], "https://pjoin.local");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/dashboard");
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
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
  });
});
