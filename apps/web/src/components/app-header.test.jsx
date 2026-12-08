import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  clearAuthenticated: vi.fn(),
  getCurrentUser: vi.fn(),
  markAuthenticated: vi.fn(),
  pathname: "/",
  wasAuthenticated: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("next/image", () => ({
  default: (props) => {
    const imageProps = { ...props };
    delete imageProps.priority;
    delete imageProps.unoptimized;
    return React.createElement("img", imageProps);
  },
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => React.createElement("a", { href, ...props }, children),
}));
vi.mock("../lib/auth/client", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("../lib/auth/session-state", () => ({
  clearAuthenticated: mocks.clearAuthenticated,
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));

import AppHeader from "./app-header";
import QueryProvider from "../providers/QueryProvider";

function renderHeader() {
  return render(<QueryProvider><AppHeader /></QueryProvider>);
}

beforeEach(() => {
  mocks.pathname = "/";
  mocks.wasAuthenticated.mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AppHeader", () => {
  test("uses the shared session user in one authenticated header", async () => {
    mocks.pathname = "/login";
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    renderHeader();

    expect((await screen.findByRole("link", { name: "내 프로필" })).textContent).toBe("민");
    expect(screen.getAllByRole("banner")).toHaveLength(1);
    expect(mocks.getCurrentUser).toHaveBeenCalledOnce();
  });

  test("shows a login entry point to unauthenticated users on public pages", async () => {
    mocks.pathname = "/project/123";
    mocks.getCurrentUser.mockRejectedValue(
      new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    );
    renderHeader();

    expect((await screen.findByRole("link", { name: "로그인" })).getAttribute("href")).toBe("/login");
    expect(screen.getAllByRole("banner")).toHaveLength(1);
  });

  test.each(["/login", "/signup"])("keeps the %s header free of a redundant login link", async (pathname) => {
    mocks.pathname = pathname;
    mocks.getCurrentUser.mockRejectedValue(
      new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    );
    renderHeader();

    expect(await screen.findByRole("link", { name: "프로젝트 탐색" })).toBeTruthy();
    await vi.waitFor(() => expect(mocks.getCurrentUser).toHaveBeenCalledOnce());
    expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
    expect(screen.getAllByRole("banner")).toHaveLength(1);
  });

});
