import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  clearAuthenticated: vi.fn(),
  getCurrentUser: vi.fn(),
  logout: vi.fn(),
  markAuthenticated: vi.fn(),
  pathname: "/",
  router: { replace: vi.fn(), refresh: vi.fn() },
  wasAuthenticated: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => mocks.router,
}));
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
vi.mock("../lib/auth/client", () => ({ getCurrentUser: mocks.getCurrentUser, logout: mocks.logout }));
vi.mock("../lib/auth/session-state", () => ({
  clearAuthenticated: mocks.clearAuthenticated,
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));

import AppHeader from "./app-header";
import { useDiscardNavigation } from "../lib/use-discard-navigation";
import { ToastProvider } from "./toast/ToastProvider";
import QueryProvider from "../providers/QueryProvider";

function renderHeader() {
  return render(<QueryProvider><ToastProvider><AppHeader /></ToastProvider></QueryProvider>);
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
  test("waits for the session before showing project navigation", async () => {
    let resolveSession;
    mocks.getCurrentUser.mockReturnValue(new Promise((resolve) => {
      resolveSession = resolve;
    }));
    renderHeader();

    expect(screen.getByRole("link", { name: "P Join 홈" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "프로젝트 탐색" })).toBeNull();

    resolveSession({ data: { id: "user-1", nickname: "민지" } });
    const navigation = await screen.findByRole("navigation", { name: "주요 메뉴" });
    expect(within(navigation).getByRole("link", { name: "프로젝트 탐색" })).toBeTruthy();
    expect(within(navigation).getByRole("link", { name: "내 프로젝트" })).toBeTruthy();
  });

  test("uses the shared session user in one authenticated header", async () => {
    mocks.pathname = "/login";
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    renderHeader();

    expect(within(await screen.findByRole("link", { name: "내 프로필" })).getByText("민")).toBeTruthy();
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

  test.each(["/project", "/project/123"])("signs out without navigating away from %s", async (pathname) => {
    mocks.pathname = pathname;
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    let finishLogout;
    mocks.logout.mockReturnValue(new Promise((resolve) => { finishLogout = resolve; }));
    const user = userEvent.setup();
    renderHeader();

    const button = await screen.findByRole("button", { name: "로그아웃" });
    expect(button.previousElementSibling).toBe(screen.getByRole("link", { name: "내 프로필" }));
    await user.click(button);
    expect(button.disabled).toBe(true);
    await user.click(button);
    expect(mocks.logout).toHaveBeenCalledOnce();
    finishLogout();

    await screen.findByRole("link", { name: "로그인" });
    expect(screen.queryByRole("button", { name: "로그아웃" })).toBeNull();
    expect(mocks.clearAuthenticated).toHaveBeenCalledOnce();
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.router.refresh).not.toHaveBeenCalled();
  });

  test("waits for the editor's discard confirmation before signing out", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    mocks.logout.mockResolvedValue(null);
    function DirtyEditor() {
      const navigation = useDiscardNavigation(true, "testLogoutGuard");
      return navigation.destination && <>
        <button onClick={navigation.dismiss}>계속 편집</button>
        <button onClick={navigation.leave}>변경사항 버리기</button>
      </>;
    }
    const user = userEvent.setup();
    render(<QueryProvider><ToastProvider><AppHeader /><DirtyEditor /></ToastProvider></QueryProvider>);

    const logoutButton = await screen.findByRole("button", { name: "로그아웃" });
    await user.click(logoutButton);
    await user.click(screen.getByRole("button", { name: "계속 편집" }));
    expect(mocks.logout).not.toHaveBeenCalled();

    await user.click(logoutButton);
    await user.click(screen.getByRole("button", { name: "변경사항 버리기" }));
    await screen.findByRole("link", { name: "로그인" });
    expect(mocks.logout).toHaveBeenCalledOnce();
  });

  test("keeps the profile and allows retry when logout fails", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1", nickname: "민지" } });
    mocks.logout.mockRejectedValue(new Error("Network error"));
    renderHeader();

    const button = await screen.findByRole("button", { name: "로그아웃" });
    await userEvent.click(button);

    await within(screen.getByRole("alert")).findByText("로그아웃하지 못했습니다. 다시 시도해 주세요.");
    expect(button.disabled).toBe(false);
    expect(screen.getByRole("link", { name: "내 프로필" })).toBeTruthy();
    expect(mocks.router.replace).not.toHaveBeenCalled();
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
