import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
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
  default: ({ children, href, ...props }) => React.createElement("a", { href, ...props }, children),
}));
vi.mock("../lib/auth/client", () => ({
  getProfile: mocks.getProfile,
}));

import AuthenticatedHeader from "./authenticated-header";

beforeEach(() => {
  mocks.pathname = "/account";
  mocks.getProfile.mockResolvedValue({
    data: { nickname: "민지", avatarUrl: "https://example.com/avatar.webp" },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AuthenticatedHeader", () => {
  test("highlights the active navigation link based on the current pathname", () => {
    mocks.pathname = "/admin/project";
    render(<AuthenticatedHeader avatarUrl={null} nickname="민지" />);

    expect(screen.getByRole("link", { name: "내 프로젝트" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "프로젝트 탐색" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("aria-current")).toBeNull();
  });

  test("uses explicit avatarUrl and nickname props without fetching the profile", () => {
    render(<AuthenticatedHeader avatarUrl={null} nickname="민지" />);

    expect(mocks.getProfile).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "내 프로필" }).textContent).toBe("민");
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("href")).toBe("/account");
    expect(screen.getByRole("link", { name: "내 프로필" }).getAttribute("aria-current")).toBe("page");
  });

  test("loads the profile automatically when props are omitted", async () => {
    mocks.pathname = "/project/123";
    render(<AuthenticatedHeader />);

    expect(screen.getByRole("link", { name: "프로젝트 탐색" }).getAttribute("aria-current")).toBe("page");
    const avatarLink = await screen.findByRole("link", { name: "내 프로필" });
    await vi.waitFor(() => {
      expect(avatarLink.querySelector('img[src="https://example.com/avatar.webp"]')).toBeTruthy();
    });
  });
});
