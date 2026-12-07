import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  login: vi.fn(),
  markAuthenticated: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
  useSearchParams: () => mocks.searchParams,
}));
vi.mock("next/image", () => ({ default: (props) => React.createElement("img", props) }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => React.createElement("a", { href, ...props }, children),
}));
vi.mock("../../lib/auth/client", () => ({
  getCurrentUser: mocks.getCurrentUser,
  login: mocks.login,
}));
vi.mock("../../lib/auth/session-state", () => ({ markAuthenticated: mocks.markAuthenticated }));

import LoginForm from "./login-form";

beforeEach(() => {
  mocks.searchParams = new URLSearchParams();
  mocks.getCurrentUser.mockRejectedValue(new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("LoginForm", () => {
  test("enables submission only after both credentials are entered", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const submit = screen.getByRole("button", { name: "로그인" });
    expect(submit.disabled).toBe(true);

    await user.type(screen.getByLabelText("ID 또는 이메일"), "tester_1");
    expect(submit.disabled).toBe(true);
    await user.type(screen.getByLabelText("비밀번호"), "correct-password");
    expect(submit.disabled).toBe(false);
  });

  test("keeps the identifier and clears the password after invalid credentials", async () => {
    const user = userEvent.setup();
    mocks.login.mockRejectedValue(new ApiClientError(401, "INVALID_CREDENTIALS", "invalid"));
    render(<LoginForm />);
    const identifier = screen.getByLabelText("ID 또는 이메일");
    const password = screen.getByLabelText("비밀번호");
    await user.type(identifier, "tester_1");
    await user.type(password, "wrong-password");
    await user.click(screen.getByRole("button", { name: "로그인" }));

    expect(await screen.findByText("일치하는 회원 정보를 찾을 수 없어요.")).toBeTruthy();
    expect(identifier.value).toBe("tester_1");
    expect(password.value).toBe("");
    expect(password.getAttribute("aria-invalid")).toBe("true");
  });

  test("presents a 503 as a page service error, not a password error", async () => {
    const user = userEvent.setup();
    mocks.login.mockRejectedValue(new ApiClientError(503, "SERVICE_UNAVAILABLE", "unavailable"));
    render(<LoginForm />);
    const password = screen.getByLabelText("비밀번호");
    await user.type(screen.getByLabelText("ID 또는 이메일"), "tester_1");
    await user.type(password, "correct-password");
    await user.click(screen.getByRole("button", { name: "로그인" }));

    expect(await screen.findByText("일시적인 오류입니다. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(password.getAttribute("aria-invalid")).toBe("false");
    expect(password.hasAttribute("aria-describedby")).toBe(false);
  });

  test("toggles password visibility with an accessible control", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const password = screen.getByLabelText("비밀번호");
    expect(password.type).toBe("password");
    await user.click(screen.getByRole("button", { name: "비밀번호 표시" }));
    expect(password.type).toBe("text");
    expect(screen.getByRole("button", { name: "비밀번호 숨기기" })).toBeTruthy();
  });

  test("redirects an existing session to the safe return destination", async () => {
    mocks.searchParams = new URLSearchParams("returnTo=%2Fproject%2F123");
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1" } });
    render(<LoginForm />);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/project/123"));
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
  });

  test("explains that the account exists after signup session storage fails", () => {
    mocks.searchParams = new URLSearchParams("reason=signup-session");
    render(<LoginForm />);
    expect(screen.getByText("계정은 생성되었습니다. 새 계정으로 로그인해 주세요.")).toBeTruthy();
  });

  test("explains that a changed password requires signing in again", () => {
    mocks.searchParams = new URLSearchParams("reason=password-changed&returnTo=%2Faccount");
    render(<LoginForm />);
    expect(screen.getByText("비밀번호가 변경되었습니다. 다시 로그인해 주세요.")).toBeTruthy();
  });

  test("preserves the requested destination in the signup link", () => {
    mocks.searchParams = new URLSearchParams("returnTo=%2Fproject%2F123%3Ftab%3Dissues%23open");
    render(<LoginForm />);
    expect(screen.getByRole("link", { name: "회원가입" }).getAttribute("href"))
      .toBe("/signup?returnTo=%2Fproject%2F123%3Ftab%3Dissues%23open");
  });
});
