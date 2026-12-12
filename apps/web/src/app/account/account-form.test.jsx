import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../../lib/api/client.js";

const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(),
  clearAuthenticated: vi.fn(),
  authUser: { id: "user-1" },
  getCurrentUser: vi.fn(),
  getWithdrawalStatus: vi.fn(),
  withdrawAccount: vi.fn(),
  getProfile: vi.fn(),
  markAuthenticated: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  searchTechStacks: vi.fn(),
  setUnauthenticated: vi.fn(),
  updateAuthenticatedUser: vi.fn(),
  updateProfile: vi.fn(),
  uploadProfileAvatar: vi.fn(),
  wasAuthenticated: vi.fn(),
}));

vi.mock("../../features/project-management/project-api", () => ({
  searchTechStacks: mocks.searchTechStacks,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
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
vi.mock("../../lib/auth/client", () => ({
  changePassword: mocks.changePassword,
  getCurrentUser: mocks.getCurrentUser,
  getWithdrawalStatus: mocks.getWithdrawalStatus,
  withdrawAccount: mocks.withdrawAccount,
  getProfile: mocks.getProfile,
  updateProfile: mocks.updateProfile,
  uploadProfileAvatar: mocks.uploadProfileAvatar,
}));
vi.mock("../../lib/auth/session-state", () => ({
  clearAuthenticated: mocks.clearAuthenticated,
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));
vi.mock("../../components/auth-session", () => ({
  useAuthSession: () => ({
    setUnauthenticated: mocks.setUnauthenticated,
    updateAuthenticatedUser: mocks.updateAuthenticatedUser,
    user: mocks.authUser,
  }),
}));

import AccountForm from "./account-form";
import QueryProvider from "../../providers/QueryProvider";

const profile = {
  id: "user-1",
  nickname: "민지",
  bio: "소개글입니다!",
  websiteUrl: "https://example.com",
  avatarUrl: null,
};

function renderAccount() {
  return render(<QueryProvider><AccountForm /></QueryProvider>);
}

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
  window.sessionStorage.clear();
  mocks.authUser = { id: profile.id };
  mocks.getCurrentUser.mockResolvedValue({ data: { id: profile.id } });
  mocks.wasAuthenticated.mockReturnValue(true);
  mocks.getProfile.mockResolvedValue({ data: profile });
  mocks.updateProfile.mockResolvedValue({ data: profile });
  mocks.uploadProfileAvatar.mockResolvedValue({ data: { avatarUrl: "/avatar.webp" } });
  mocks.changePassword.mockResolvedValue(null);
  vi.stubGlobal("URL", class extends globalThis.URL {});
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ close: vi.fn() }));
});

afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("AccountForm", () => {
  test("loads the current profile into editable fields", async () => {
    renderAccount();

    expect(await screen.findByDisplayValue("민지")).toBeTruthy();
    expect(screen.getByDisplayValue("소개글입니다!")).toBeTruthy();
    expect(screen.getByDisplayValue("https://example.com")).toBeTruthy();
    expect(document.querySelector(`img[src="/profile-camera.svg"]`)).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "기술 스택 검색" }).disabled).toBe(false);
  });

  test("searches, edits, and reloads profile technology stacks after saving", async () => {
    const user = userEvent.setup();
    const react = { techStackId: "react", name: "React" };
    const typescript = { techStackId: "typescript", name: "TypeScript" };
    const updated = { ...profile, techStacks: [{ ...typescript, name: "TypeScript (공식)" }] };
    mocks.getProfile.mockResolvedValueOnce({ data: { ...profile, techStacks: [react] } });
    mocks.searchTechStacks
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("검색 실패"))
      .mockResolvedValueOnce([react, typescript]);
    mocks.updateProfile
      .mockRejectedValueOnce(new ApiClientError(400, "INVALID_TECH_STACK", "선택한 기술 스택을 확인해 주세요.", "techStackIds"))
      .mockResolvedValueOnce({ data: updated });

    const view = renderAccount();
    const search = await screen.findByRole("searchbox", { name: "기술 스택 검색" });
    fireEvent.change(search, { target: { value: "no-results" } });
    expect(await screen.findByText("검색 결과가 없습니다.")).toBeTruthy();
    fireEvent.change(search, { target: { value: "js" } });
    expect(await screen.findByText("기술 스택을 불러오지 못했습니다.")).toBeTruthy();
    const stackCard = screen.getByRole("region", { name: "기술 스택" });
    await user.click(within(stackCard).getByRole("button", { name: "다시 시도" }));
    expect(mocks.searchTechStacks).toHaveBeenLastCalledWith("js", expect.any(AbortSignal));
    expect((await screen.findByRole("button", { name: /^React.*선택됨$/ })).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "TypeScript" }));
    await user.click(screen.getByRole("button", { name: "React 제거" }));
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));
    expect(await screen.findByText("선택한 기술 스택을 확인해 주세요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TypeScript 제거" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));
    expect(await screen.findByText("프로필을 저장했습니다.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TypeScript (공식) 제거" })).toBeTruthy();
    expect(mocks.getProfile).toHaveBeenCalledTimes(1);
    expect(mocks.updateProfile).toHaveBeenLastCalledWith({
      nickname: profile.nickname,
      bio: profile.bio,
      websiteUrl: profile.websiteUrl,
      techStackIds: ["typescript"],
    });

    view.unmount();
    mocks.getProfile.mockResolvedValueOnce({ data: updated });
    renderAccount();
    expect(await screen.findByRole("button", { name: "TypeScript (공식) 제거" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "React 제거" })).toBeNull();
    expect(mocks.getProfile).toHaveBeenCalledTimes(2);
  });

  test("restoring a text-only draft preserves newer technology stacks", async () => {
    const react = { techStackId: "react", name: "React" };
    const updated = { ...profile, techStacks: [{ techStackId: "typescript", name: "TypeScript" }] };
    mocks.getProfile.mockResolvedValueOnce({ data: { ...profile, techStacks: [react] } });
    mocks.getCurrentUser.mockRejectedValueOnce(new Error("세션 확인 실패"));
    const view = renderAccount();
    fireEvent.change(await screen.findByLabelText("닉네임"), { target: { value: "복원닉네임" } });
    fireEvent.click(screen.getByRole("button", { name: "프로필 저장" }));
    await screen.findByText("현재 로그인 계정을 확인하지 못했습니다. 다시 시도해 주세요.");
    view.unmount();

    const saved = { ...updated, nickname: "복원닉네임" };
    mocks.getProfile.mockResolvedValueOnce({ data: updated }).mockResolvedValueOnce({ data: saved });
    mocks.updateProfile.mockResolvedValueOnce({ data: saved });
    renderAccount();
    expect(await screen.findByDisplayValue("복원닉네임")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TypeScript 제거" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "React 제거" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "프로필 저장" }));
    expect(await screen.findByText("프로필을 저장했습니다.")).toBeTruthy();
    expect(mocks.updateProfile).toHaveBeenCalledExactlyOnceWith({
      nickname: "복원닉네임",
      bio: profile.bio,
      websiteUrl: profile.websiteUrl,
    });
  });

  test("ignores a previous user's late profile response after the account changes", async () => {
    let resolveFirstProfile;
    const firstProfile = new Promise((resolve) => { resolveFirstProfile = resolve; });
    const secondProfile = { ...profile, id: "user-2", nickname: "사용자B" };
    mocks.getProfile
      .mockReturnValueOnce(firstProfile)
      .mockResolvedValueOnce({ data: secondProfile });

    const view = renderAccount();
    await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledOnce());

    mocks.authUser = { id: "user-2" };
    view.rerender(<QueryProvider><AccountForm /></QueryProvider>);
    expect(await screen.findByDisplayValue("사용자B")).toBeTruthy();

    await act(async () => {
      resolveFirstProfile({ data: profile });
      await firstProfile;
    });
    expect(screen.getByDisplayValue("사용자B")).toBeTruthy();
    expect(screen.queryByDisplayValue("민지")).toBeNull();
  });

  test("discards the selected avatar when the authenticated account changes", async () => {
    const view = renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    const input = view.container.querySelector('input[type="file"]');
    fireEvent.change(input, {
      target: { files: [new File(["png"], "old-account.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());

    mocks.authUser = { id: "user-2" };
    mocks.getProfile.mockResolvedValue({ data: { ...profile, id: "user-2", nickname: "사용자B" } });
    view.rerender(<QueryProvider><AccountForm /></QueryProvider>);

    expect(await screen.findByDisplayValue("사용자B")).toBeTruthy();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(view.container.querySelector('img[src="blob:avatar"]')).toBeNull();
  });

  test("shows the eligibility loading message only after 500 ms", async () => {
    let resolveStatus;
    mocks.getWithdrawalStatus.mockReturnValue(new Promise((resolve) => { resolveStatus = resolve; }));
    renderAccount();
    await screen.findByLabelText("닉네임");

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "회원 탈퇴" });
    expect(confirm.disabled).toBe(true);
    act(() => vi.advanceTimersByTime(499));
    expect(within(dialog).queryByText("탈퇴 조건을 확인하는 중…")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(within(dialog).getByText("탈퇴 조건을 확인하는 중…")).toBeTruthy();
    await act(async () => resolveStatus({ data: { blockers: [] } }));
    expect(within(dialog).queryByText("탈퇴 조건을 확인하는 중…")).toBeNull();
    expect(confirm.disabled).toBe(false);
    vi.useRealTimers();
  });

  test("does not show a loading message after a fast eligibility response", async () => {
    mocks.getWithdrawalStatus.mockResolvedValue({ data: { blockers: [] } });
    renderAccount();
    await screen.findByLabelText("닉네임");

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    await act(async () => {});
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByText("탈퇴 조건을 확인하는 중…")).toBeNull();
    vi.useRealTimers();
  });

  test("checks withdrawal eligibility again inside the dialog after a failed request", async () => {
    const user = userEvent.setup();
    mocks.getWithdrawalStatus
      .mockRejectedValueOnce(new Error("탈퇴 조건을 확인할 수 없습니다."))
      .mockResolvedValueOnce({ data: { blockers: [] } });
    renderAccount();
    await screen.findByLabelText("닉네임");

    await user.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "회원 탈퇴" });
    const retry = await within(dialog).findByRole("button", { name: "다시 확인" });
    expect(confirm.disabled).toBe(true);
    await user.click(retry);
    await waitFor(() => expect(confirm.disabled).toBe(false));
    expect(mocks.withdrawAccount).not.toHaveBeenCalled();
  });

  test("updates the shared session after successful withdrawal before navigating", async () => {
    const user = userEvent.setup();
    mocks.getWithdrawalStatus.mockResolvedValue({ data: { blockers: [] } });
    mocks.withdrawAccount.mockResolvedValueOnce(null);
    // Keep navigation pending in jsdom while checking the handoff to the session hook.
    mocks.setUnauthenticated.mockImplementationOnce(() => new Promise(() => {}));
    renderAccount();
    await screen.findByLabelText("닉네임");

    await user.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "회원 탈퇴" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    await user.click(confirm);

    expect(mocks.withdrawAccount).toHaveBeenCalledWith([]);
    expect(mocks.setUnauthenticated).toHaveBeenCalledOnce();
  });

  test("opens and closes the withdrawal UI without changing account state", async () => {
    const user = userEvent.setup();
    mocks.getWithdrawalStatus.mockResolvedValue({ data: {
      blockers: [{ id: "project-1", title: "진행 중인 팀", action: "transfer" }],
    } });
    renderAccount();
    await screen.findByLabelText("닉네임");

    const entry = screen.getByRole("button", { name: "회원 탈퇴" });
    await user.click(entry);
    const dialog = screen.getByRole("dialog", { name: "P Join에서 탈퇴할까요?" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "취소" }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(entry);

    await user.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    const modal = screen.getByRole("dialog", { name: "P Join에서 탈퇴할까요?" });
    await user.click(within(modal).getByRole("button", { name: "회원 탈퇴" }));
    expect(await screen.findByRole("link", { name: "진행 중인 팀 · 소유권 이전" })).toBeTruthy();
    expect(mocks.withdrawAccount).not.toHaveBeenCalled();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  test("rejects a website URL longer than the server limit before saving", async () => {
    renderAccount();
    const website = await screen.findByLabelText("외부 포트폴리오 URL");
    fireEvent.change(website, { target: { value: `https://example.com/${"a".repeat(2_100)}` } });
    fireEvent.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(screen.getByText("외부 URL은 2,048자 이내로 입력해 주세요.")).toBeTruthy();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(website.getAttribute("maxlength")).toBeNull();
  });

  test("counts emoji as one nickname character like the API", async () => {
    const user = userEvent.setup();
    renderAccount();
    const nickname = await screen.findByLabelText("닉네임");
    await user.clear(nickname);
    await user.type(nickname, "😀".repeat(20));
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledWith(expect.objectContaining({
      nickname: "😀".repeat(20),
    })));
  });

  test("blocks profile saving if the authenticated account has changed", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-2" } });
    renderAccount();
    await screen.findByLabelText("닉네임");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(await screen.findByText("로그인한 계정이 변경되었습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.")).toBeTruthy();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(mocks.uploadProfileAvatar).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "프로필 저장" }).disabled).toBe(false);
  });

  test("validates the website scheme and bio length before saving", async () => {
    renderAccount();
    await screen.findByLabelText("외부 포트폴리오 URL");
    fireEvent.change(screen.getByLabelText("외부 포트폴리오 URL"), {
      target: { value: "javascript:alert(1)" },
    });
    fireEvent.change(screen.getByLabelText("소개글"), { target: { value: "가".repeat(501) } });
    fireEvent.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(screen.getByText("http:// 또는 https://로 시작하는 주소를 입력해 주세요.")).toBeTruthy();
    expect(screen.getByText("소개글은 500자 이내로 입력해 주세요.")).toBeTruthy();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  test("keeps the account screen available while loading fails and retries", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getProfile
      .mockRejectedValueOnce(new ApiClientError(
        503,
        "SERVICE_UNAVAILABLE",
        "unavailable",
        undefined,
        "request-503",
      ))
      .mockResolvedValueOnce({ data: profile });
    renderAccount();

    expect(await screen.findByRole("heading", { name: "일시적인 오류가 발생했습니다" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByDisplayValue("민지")).toBeTruthy();
    expect(mocks.getProfile).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledWith("API 페이지 오류", {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      requestId: "request-503",
    });
    errorLog.mockRestore();
  });

  test("shows the shared permission state when profile access is forbidden", async () => {
    mocks.getProfile.mockRejectedValueOnce(new ApiClientError(403, "FORBIDDEN", "forbidden"));
    renderAccount();

    expect(await screen.findByRole("heading", { name: "접근 권한이 없습니다" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "이전 화면" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  test("restores non-sensitive profile input after an unauthenticated save", async () => {
    const user = userEvent.setup();
    mocks.updateProfile.mockRejectedValueOnce(new ApiClientError(
      401,
      "UNAUTHENTICATED",
      "로그인이 필요합니다.",
    ));
    const firstRender = renderAccount();
    const nickname = await screen.findByLabelText("닉네임");
    await user.clear(nickname);
    await user.type(nickname, "복원할닉네임");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledOnce());
    firstRender.unmount();

    mocks.updateProfile.mockResolvedValue({ data: profile });
    renderAccount();
    expect(await screen.findByDisplayValue("복원할닉네임")).toBeTruthy();
    expect(screen.getByText("저장되지 않은 입력을 복원했습니다. 확인 후 다시 저장해 주세요.")).toBeTruthy();
  });

  test("does not restore another user's saved draft", async () => {
    const user = userEvent.setup();
    mocks.updateProfile.mockRejectedValueOnce(new ApiClientError(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
    const firstRender = renderAccount();
    const nickname = await screen.findByLabelText("닉네임");
    await user.clear(nickname);
    await user.type(nickname, "사용자A초안");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledOnce());
    firstRender.unmount();

    mocks.getProfile.mockResolvedValue({
      data: { ...profile, id: "user-2", nickname: "사용자B" },
    });
    mocks.authUser = { id: "user-2" };
    renderAccount();
    expect(await screen.findByDisplayValue("사용자B")).toBeTruthy();
    expect(screen.queryByDisplayValue("사용자A초안")).toBeNull();
    expect(window.sessionStorage.getItem("pjoin:account-profile-draft")).toBeNull();
  });

  test("saves profile fields and reads the canonical profile again", async () => {
    const user = userEvent.setup();
    mocks.getProfile
      .mockResolvedValueOnce({ data: profile })
      .mockResolvedValueOnce({ data: { ...profile, nickname: "새닉네임" } });
    renderAccount();
    const nickname = await screen.findByLabelText("닉네임");
    await user.clear(nickname);
    await user.type(nickname, "새닉네임");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledWith({
      nickname: "새닉네임",
      bio: "소개글입니다!",
      websiteUrl: "https://example.com",
    }));
    expect(await screen.findByText("프로필을 저장했습니다.")).toBeTruthy();
    expect(mocks.getProfile).toHaveBeenCalledTimes(2);
  });

  test("maps duplicate nickname errors to the nickname field", async () => {
    const user = userEvent.setup();
    mocks.updateProfile.mockRejectedValue(new ApiClientError(
      409,
      "DUPLICATE_NICKNAME",
      "이미 사용 중인 닉네임입니다.",
      "nickname",
    ));
    renderAccount();
    await screen.findByLabelText("닉네임");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(await screen.findByText("이미 사용 중인 닉네임입니다.")).toBeTruthy();
    expect(screen.getByLabelText("닉네임").getAttribute("aria-invalid")).toBe("true");
  });

  test("rejects empty, unsupported, and oversized avatar files before upload", async () => {
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [new File([], "empty.png", { type: "image/png" })] } });
    expect(screen.getByText("비어 있지 않은 PNG 또는 JPG 이미지를 선택해 주세요.")).toBeTruthy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { files: [new File(["gif"], "avatar.gif", { type: "image/gif" })] } });
    expect(screen.getByText("PNG 또는 JPG 이미지만 선택할 수 있습니다.")).toBeTruthy();

    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "avatar.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [oversized] } });
    expect(screen.getByText("프로필 사진은 5MB 이하만 선택할 수 있습니다.")).toBeTruthy();
    expect(mocks.uploadProfileAvatar).not.toHaveBeenCalled();
  });

  test("rejects an image that cannot be decoded and revokes its preview URL", async () => {
    vi.mocked(globalThis.createImageBitmap).mockRejectedValueOnce(new Error("decode failed"));
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    fireEvent.change(document.querySelector('input[type="file"]'), {
      target: { files: [new File(["not-png"], "broken.png", { type: "image/png" })] },
    });

    expect(await screen.findByText("손상되지 않은 PNG 또는 JPG 이미지를 선택해 주세요.")).toBeTruthy();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(mocks.uploadProfileAvatar).not.toHaveBeenCalled();
  });

  test("uploads a selected avatar when the profile is saved", async () => {
    const user = userEvent.setup();
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    const input = document.querySelector('input[type="file"]');
    const file = new File(["png"], "avatar.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    await waitFor(() => expect(mocks.uploadProfileAvatar).toHaveBeenCalledWith(file));
  });

  test("shows both the profile error and partial-save notice when only the avatar succeeds", async () => {
    const user = userEvent.setup();
    mocks.updateProfile.mockRejectedValue(new ApiClientError(
      503,
      "SERVICE_UNAVAILABLE",
      "프로필을 저장할 수 없습니다.",
    ));
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    const file = new File(["png"], "avatar.png", { type: "image/png" });
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } });
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(await screen.findByText("일시적인 오류입니다. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(screen.getByText("일부 항목을 저장했습니다. 오류가 있는 항목을 확인해 주세요.")).toBeTruthy();
  });

  test("keeps an avatar validation error when saving other profile fields", async () => {
    const user = userEvent.setup();
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    fireEvent.change(document.querySelector('input[type="file"]'), {
      target: { files: [new File([], "empty.png", { type: "image/png" })] },
    });
    fireEvent.change(screen.getByLabelText("외부 포트폴리오 URL"), {
      target: { value: "javascript:invalid" },
    });
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    expect(await screen.findByText("비어 있지 않은 PNG 또는 JPG 이미지를 선택해 주세요.")).toBeTruthy();
    expect(screen.getByText("http:// 또는 https://로 시작하는 주소를 입력해 주세요.")).toBeTruthy();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  test("submits the profile form with Enter from a text field", async () => {
    const user = userEvent.setup();
    renderAccount();
    const nickname = await screen.findByLabelText("닉네임");
    await user.type(nickname, "{Enter}");

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledOnce());
  });

  test("uses the upload response when the follow-up profile response has no data", async () => {
    const user = userEvent.setup();
    mocks.getProfile
      .mockResolvedValueOnce({ data: profile })
      .mockResolvedValueOnce({ data: null });
    renderAccount();
    await screen.findByLabelText("프로필 사진 변경");
    fireEvent.change(document.querySelector('input[type="file"]'), {
      target: { files: [new File(["png"], "avatar.png", { type: "image/png" })] },
    });
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    await waitFor(() => {
      const previews = screen.getAllByRole("img", { name: "현재 프로필 사진 미리보기" });
      expect(previews[0].getAttribute("src")).toBe("/avatar.webp");
    });
    expect(screen.getByText("변경 사항은 저장됐지만 최신 프로필을 확인하지 못했습니다. 새로고침해 확인해 주세요.")).toBeTruthy();
  });

  test("rejects a malformed initial profile response and supports retry", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getProfile
      .mockResolvedValueOnce({ data: { nickname: "ID 없음" } })
      .mockResolvedValueOnce({ data: profile });
    renderAccount();

    expect(await screen.findByRole("heading", { name: "서버 응답을 확인할 수 없습니다" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByDisplayValue("민지")).toBeTruthy();
    errorLog.mockRestore();
  });

  test("shows the current-password error beside its field", async () => {
    const user = userEvent.setup();
    mocks.changePassword.mockRejectedValue(new ApiClientError(
      400,
      "INVALID_CURRENT_PASSWORD",
      "현재 비밀번호가 올바르지 않습니다.",
      "currentPassword",
    ));
    renderAccount();
    await screen.findByLabelText("현재 비밀번호");
    await user.type(screen.getByLabelText("현재 비밀번호"), "wrong-password");
    await user.type(screen.getByLabelText("새 비밀번호"), "new-password");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "new-password");
    await user.click(screen.getByRole("button", { name: "변경" }));

    expect(await screen.findByText("현재 비밀번호가 올바르지 않습니다.")).toBeTruthy();
    expect(screen.getByLabelText("현재 비밀번호").getAttribute("aria-describedby"))
      .toBe("current-password-error");
  });

  test("does not submit mismatched new passwords", async () => {
    const user = userEvent.setup();
    renderAccount();
    await user.type(await screen.findByLabelText("현재 비밀번호"), "old-password");
    await user.type(screen.getByLabelText("새 비밀번호"), "new-password");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "different-password");
    await user.click(screen.getByRole("button", { name: "변경" }));

    expect(await screen.findByText("새 비밀번호가 일치하지 않습니다.")).toBeTruthy();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  test("toggles both password fields with accessible controls", async () => {
    const user = userEvent.setup();
    renderAccount();
    const currentPassword = await screen.findByLabelText("현재 비밀번호");
    const newPassword = screen.getByLabelText("새 비밀번호");

    await user.click(screen.getByRole("button", { name: "현재 비밀번호 표시" }));
    await user.click(screen.getByRole("button", { name: "새 비밀번호 표시" }));
    expect(currentPassword.type).toBe("text");
    expect(newPassword.type).toBe("text");
    expect(screen.getByRole("button", { name: "현재 비밀번호 숨기기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "새 비밀번호 숨기기" })).toBeTruthy();
  });

  test("clears the session marker and redirects after a password change", async () => {
    const user = userEvent.setup();
    renderAccount();
    await screen.findByLabelText("현재 비밀번호");
    await user.type(screen.getByLabelText("현재 비밀번호"), "old-password");
    await user.type(screen.getByLabelText("새 비밀번호"), "new-password");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "new-password");
    await user.click(screen.getByRole("button", { name: "변경" }));

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(
      "/login?returnTo=%2Faccount&reason=password-changed",
    ));
    expect(mocks.setUnauthenticated).toHaveBeenCalledOnce();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  test("does not allow a password change while a profile save is pending", async () => {
    const user = userEvent.setup();
    let resolveUpdate;
    mocks.updateProfile.mockReturnValue(new Promise((resolve) => { resolveUpdate = resolve; }));
    renderAccount();
    await screen.findByLabelText("닉네임");
    await user.type(screen.getByLabelText("현재 비밀번호"), "old-password");
    await user.type(screen.getByLabelText("새 비밀번호"), "new-password");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "new-password");
    await user.click(screen.getByRole("button", { name: "프로필 저장" }));

    const passwordButton = screen.getByRole("button", { name: "변경" });
    expect(passwordButton.disabled).toBe(true);
    expect(screen.getByLabelText("닉네임").disabled).toBe(true);
    expect(screen.getByLabelText("소개글").disabled).toBe(true);
    expect(screen.getByLabelText("외부 포트폴리오 URL").disabled).toBe(true);
    expect(screen.getByLabelText("프로필 사진 변경").disabled).toBe(true);
    expect(screen.getByLabelText("현재 비밀번호").disabled).toBe(true);
    fireEvent.submit(passwordButton.closest("form"));
    expect(mocks.changePassword).not.toHaveBeenCalled();
    resolveUpdate({ data: profile });
    await waitFor(() => expect(screen.getByText("프로필을 저장했습니다.")).toBeTruthy());
  });
});
