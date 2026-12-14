import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pathname: "/account",
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
}));
vi.mock("next/image", () => ({
  default: (props) => {
    const imageProps = { ...props };
    delete imageProps.unoptimized;
    delete imageProps.priority;
    return React.createElement("img", imageProps);
  },
}));
vi.mock("next/link", () => ({
  default: ({ children, href, onNavigate, ...props }) => {
    function handleClick(event) {
      event.preventDefault();
      onNavigate?.();
    }

    return React.createElement("a", { href, ...props, onClick: handleClick }, children);
  },
}));
import { ProjectListToolbar } from "../app/project/_components/ProjectListToolbar";
import AuthenticatedHeader from "./authenticated-header";
import styles from "./authenticated-header.module.css";

beforeEach(() => {
  mocks.pathname = "/account";
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AuthenticatedHeader", () => {
  test("links to the dashboard and highlights it on the dashboard page", () => {
    mocks.pathname = "/dashboard";
    render(<AuthenticatedHeader avatarUrl={null} nickname="민지" />);

    const dashboardLink = screen.getByRole("link", { name: "대시보드" });
    expect(dashboardLink.getAttribute("href")).toBe("/dashboard");
    expect(dashboardLink.getAttribute("aria-current")).toBe("page");
    expect(dashboardLink.classList.contains(styles.active)).toBe(true);
    expect(screen.getByRole("link", { name: "내 프로젝트" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "프로젝트 탐색" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("aria-current")).toBeNull();
  });

  test("links to the managed project list and highlights it instead of the dashboard", () => {
    mocks.pathname = "/admin/project";
    render(<AuthenticatedHeader />);

    const dashboardLink = screen.getByRole("link", { name: "대시보드" });
    const myProjectsLink = screen.getByRole("link", { name: "내 프로젝트" });
    expect(myProjectsLink.getAttribute("href")).toBe("/admin/project");
    expect(myProjectsLink.getAttribute("aria-current")).toBe("page");
    expect(myProjectsLink.classList.contains(styles.active)).toBe(true);
    expect(dashboardLink.getAttribute("aria-current")).toBeNull();
    expect(dashboardLink.classList.contains(styles.active)).toBe(false);
  });

  test("uses explicit avatarUrl and nickname props without fetching the profile", () => {
    render(<AuthenticatedHeader avatarUrl={null} nickname="민지" />);

    expect(within(screen.getByRole("link", { name: "내 프로필" })).getByText("민")).toBeTruthy();
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("href")).toBe("/account");
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("aria-current")).toBe("page");
  });

  test("uses a stable fallback when user details are unavailable", () => {
    mocks.pathname = "/project/123";
    render(<AuthenticatedHeader />);

    expect(screen.getByRole("link", { name: "프로젝트 탐색" }).getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByRole("link", { name: "내 프로필" })).getByText("P")).toBeTruthy();
  });

  test("cancels pending search when the project link points to the current URL", () => {
    const previousUrl = window.location.href;
    window.history.replaceState(null, "", "/project");
    mocks.pathname = "/project";
    vi.useFakeTimers();
    const onSearch = vi.fn();
    const onSearchPendingChange = vi.fn();

    try {
      render(
        <>
          <AuthenticatedHeader />
          <ProjectListToolbar
            query=""
            resetVersion={0}
            onSearch={onSearch}
            onSearchPendingChange={onSearchPendingChange}
            sort="createdAt_desc"
          />
        </>,
      );
      const input = screen.getByRole("searchbox", { name: "프로젝트명 또는 기술 스택 검색" });
      fireEvent.input(input, { target: { value: "스터디" } });
      expect(onSearchPendingChange).toHaveBeenLastCalledWith(true);

      fireEvent.click(screen.getByRole("link", { name: "프로젝트 탐색" }));
      expect(input.value).toBe("");
      expect(onSearchPendingChange).toHaveBeenLastCalledWith(false);
      act(() => vi.advanceTimersByTime(500));
      expect(onSearch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      window.history.replaceState(null, "", previousUrl);
    }
  });
});
