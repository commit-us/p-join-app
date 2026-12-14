import React from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMembershipSettings: vi.fn(),
  updateMembership: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "project-1" }),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("../../../../../lib/auth/client.js", () => mocks);
vi.mock("../../../../../features/project-management/WorkspaceMembers", () => ({ default: () => null }));

import Page from "./page";

const ownerSettings = {
  title: "프로젝트",
  actorId: "owner",
  isOwner: true,
  candidates: [{ id: "member", nickname: "민지" }],
};

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
  mocks.getMembershipSettings.mockResolvedValue({ data: ownerSettings });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.resetAllMocks();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

async function requestTransfer(user) {
  await user.selectOptions(await screen.findByLabelText("이전할 멤버"), "member");
  await user.click(screen.getByRole("button", { name: "소유권 이전" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(/민지 님이 새 소유자가 됩니다/)).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "소유권 이전" }));
}

test("refreshes ownership and candidates after a stale transfer", async () => {
  const user = userEvent.setup();
  mocks.getMembershipSettings
    .mockResolvedValueOnce({ data: ownerSettings })
    .mockResolvedValueOnce({ data: { ...ownerSettings, isOwner: false, candidates: [] } });
  mocks.updateMembership.mockRejectedValue({ status: 403, message: "권한이 변경되었습니다." });
  render(<Page />);

  await requestTransfer(user);

  expect(await screen.findByRole("button", { name: "프로젝트 나가기" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe("권한이 변경되었습니다.");
});

test("restores an eligible recipient after re-login without repeating the transfer", async () => {
  const user = userEvent.setup();
  mocks.updateMembership.mockRejectedValue({ status: 401, message: "로그인이 필요합니다." });
  const page = render(<Page />);

  await requestTransfer(user);
  const login = await screen.findByRole("link", { name: "다시 로그인" });
  expect(login.getAttribute("href")).toContain("returnTo=%2Fproject%2Fproject-1%2Fsettings");
  page.unmount();
  render(<Page />);

  await waitFor(() => expect(screen.getByLabelText("이전할 멤버").value).toBe("member"));
  expect(mocks.updateMembership).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});
