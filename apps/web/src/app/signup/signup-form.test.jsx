import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  signup: vi.fn(),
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
  signup: mocks.signup,
}));
vi.mock("../../lib/auth/session-state", () => ({ markAuthenticated: mocks.markAuthenticated }));

import SignupForm from "./signup-form";

beforeEach(() => {
  mocks.searchParams = new URLSearchParams();
  mocks.getCurrentUser.mockRejectedValue(new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
  mocks.signup.mockResolvedValue({ data: { id: "user-1" } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function fillValidForm(user) {
  await user.type(screen.getByLabelText("ID"), "tester_1");
  await user.type(screen.getByLabelText("비밀번호"), "correct-password");
  await user.type(screen.getByLabelText("이메일"), "tester@example.com");
  await user.type(screen.getByLabelText("닉네임"), "테스터");
}

describe("SignupForm", () => {
  test("enables submission only after all required fields are entered", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    const submit = screen.getByRole("button", { name: "계정 만들기" });
    expect(submit.disabled).toBe(true);

    await fillValidForm(user);
    expect(submit.disabled).toBe(false);
  });

  test("shows client validation errors beside each invalid field", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText("ID"), "ABC");
    await user.type(screen.getByLabelText("비밀번호"), "short");
    await user.type(screen.getByLabelText("이메일"), "invalid");
    await user.type(screen.getByLabelText("닉네임"), "한");
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    expect(screen.getByText(/ID는 영문 소문자/)).toBeTruthy();
    expect(screen.getByText("비밀번호는 8~128자로 입력해 주세요.")).toBeTruthy();
    expect(screen.getByText("이메일 형식을 확인해 주세요.")).toBeTruthy();
    expect(screen.getByText("닉네임은 2~20자로 입력해 주세요.")).toBeTruthy();
    expect(mocks.signup).not.toHaveBeenCalled();
  });

  test("keeps account creation disabled while a field violates its rule", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.type(screen.getByLabelText("ID"), "ABC");
    await user.type(screen.getByLabelText("비밀번호"), "correct-password");
    await user.type(screen.getByLabelText("이메일"), "tester@example.com");
    await user.type(screen.getByLabelText("닉네임"), "테스터");

    expect(screen.getByRole("button", { name: "계정 만들기" }).disabled).toBe(true);
    expect(screen.getByText(/ID는 영문 소문자/)).toBeTruthy();
    expect(screen.getByLabelText("ID").getAttribute("aria-invalid")).toBe("true");
  });

  test("rejects null bytes and malformed long emails before submitting", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "tester_1" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "correct-password" } });
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: `a@${".".repeat(15000)} ` } });
    fireEvent.change(screen.getByLabelText("닉네임"), { target: { value: "테스터" } });
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    expect(screen.getByText("이메일 형식을 확인해 주세요.")).toBeTruthy();
    expect(mocks.signup).not.toHaveBeenCalled();
  });

  test("maps a duplicate response to its field and clears it when edited", async () => {
    const user = userEvent.setup();
    mocks.signup.mockRejectedValue(new ApiClientError(
      409,
      "DUPLICATE_ACCOUNT",
      "이미 사용 중인 이메일입니다.",
      "email",
    ));
    render(<SignupForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    const email = screen.getByLabelText("이메일");
    expect(await screen.findByText("이미 사용 중인 이메일입니다.")).toBeTruthy();
    expect(email.getAttribute("aria-invalid")).toBe("true");
    await user.type(email, "x");
    expect(screen.queryByText("이미 사용 중인 이메일입니다.")).toBeNull();
  });

  test("maps a server validation error to its field", async () => {
    const user = userEvent.setup();
    mocks.signup.mockRejectedValue(new ApiClientError(
      400,
      "INVALID_INPUT",
      "ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자여야 합니다.",
      "loginId",
    ));
    render(<SignupForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    expect(await screen.findByText("ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자여야 합니다.")).toBeTruthy();
    expect(screen.getByLabelText("ID").getAttribute("aria-invalid")).toBe("true");
  });

  test("keeps the return destination in the login link", () => {
    mocks.searchParams = new URLSearchParams("returnTo=%2Fproject%2F123%3Ftab%3Dissues%23open");
    render(<SignupForm />);
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href"))
      .toBe("/login?returnTo=%2Fproject%2F123%3Ftab%3Dissues%23open");
  });

  test("marks the session authenticated and returns to the requested page", async () => {
    const user = userEvent.setup();
    mocks.searchParams = new URLSearchParams("returnTo=%2Fproject%2F123");
    render(<SignupForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/project/123"));
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  test("redirects an existing session away from signup", async () => {
    mocks.searchParams = new URLSearchParams("returnTo=%2Fproject%2F123");
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-1" } });
    render(<SignupForm />);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/project/123"));
    expect(mocks.markAuthenticated).toHaveBeenCalledOnce();
  });

  test("sends a created account to login when session storage fails", async () => {
    const user = userEvent.setup();
    const requestError = new ApiClientError(503, "SIGNUP_SESSION_FAILED", "unavailable");
    requestError.accountMayExist = true;
    mocks.signup.mockRejectedValue(requestError);
    render(<SignupForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(
      "/login?returnTo=%2Fdashboard&reason=signup-session",
    ));
    expect(mocks.signup).toHaveBeenCalledOnce();
  });

  test("keeps a pre-signup service failure on the form", async () => {
    const user = userEvent.setup();
    mocks.signup.mockRejectedValue(new ApiClientError(503, "SERVICE_UNAVAILABLE", "unavailable"));
    render(<SignupForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "계정 만들기" }));

    expect(await screen.findByText("일시적인 오류입니다. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  test("prevents a second submission while signup is pending", async () => {
    const user = userEvent.setup();
    let resolveSignup;
    mocks.signup.mockReturnValue(new Promise((resolve) => { resolveSignup = resolve; }));
    render(<SignupForm />);
    await fillValidForm(user);
    const submit = screen.getByRole("button", { name: "계정 만들기" });
    await user.click(submit);

    expect(screen.getByRole("button", { name: "계정 만드는 중" }).disabled).toBe(true);
    expect(mocks.signup).toHaveBeenCalledOnce();
    resolveSignup({ data: { id: "user-1" } });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
  });

  test("toggles password visibility with an accessible control", async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    const password = screen.getByLabelText("비밀번호");
    expect(password.type).toBe("password");
    await user.click(screen.getByRole("button", { name: "비밀번호 표시" }));
    expect(password.type).toBe("text");
  });
});
