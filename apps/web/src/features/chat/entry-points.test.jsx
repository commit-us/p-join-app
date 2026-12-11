import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { chatClient } from "./client.js";
import { OPEN_SUPPORT_CHAT } from "./open-chat.js";
import ProjectSupportChats from "./project-support-chats.jsx";
import OwnerProfile from "../../app/project/[id]/_components/OwnerProfile.js";
import ProjectMembersDialog from "../project-management/ProjectMembersDialog.js";

const auth = vi.hoisted(() => ({ status: "authenticated", user: { id: "owner" } }));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => auth }));
vi.mock("./client.js", () => ({ chatClient: { listChats: vi.fn() } }));
vi.mock("../../components/overlay/Dialog", () => ({ default: ({ open, children }) => open ? <div role="dialog">{children}</div> : null }));
vi.mock("../project-management/project-api", () => ({ getProjectMembers: async () => ({
  items: [{ userId: "owner", nickname: "모집자", role: "OWNER" }, { userId: "member", nickname: "지원자", role: "MEMBER" }], totalPages: 1,
}) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); auth.status = "authenticated"; });

function mount(node) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
}

test("public owner profile sends project and peer IDs to the shared chat entry point", () => {
  const listener = vi.fn();
  window.addEventListener(OPEN_SUPPORT_CHAT, listener);
  try {
    render(<OwnerProfile owner={{ userId: "original-owner", nickname: "모집자" }} projectId="project" />);
    const button = screen.getByRole("button", { name: "모집자와 채팅" });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(listener.mock.calls[0][0].detail).toEqual({ applicationId: undefined, projectId: "project", participantId: "original-owner" });
  } finally { window.removeEventListener(OPEN_SUPPORT_CHAT, listener); }
});

test("member dialog closes before requesting chat and offers no self-chat", async () => {
  const close = vi.fn(), listener = vi.fn(() => expect(close).toHaveBeenCalledWith(false));
  window.addEventListener(OPEN_SUPPORT_CHAT, listener);
  try {
    mount(<ProjectMembersDialog projectId="project" viewerId="owner" open onOpenChange={close} />);
    fireEvent.click(await screen.findByRole("button", { name: "지원자님에게 메시지 보내기" }));
    expect(screen.queryByRole("button", { name: "모집자님에게 메시지 보내기" })).toBeNull();
    await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(listener.mock.calls[0][0].detail.participantId).toBe("member");
  } finally { window.removeEventListener(OPEN_SUPPORT_CHAT, listener); }
});

test("applicant management displays only this project's authorized application conversations", async () => {
  chatClient.listChats.mockResolvedValue({ items: [
    { applicationId: "actual-application", project: { id: "project" }, participant: { id: "applicant", nickname: "지원자" } },
    { applicationId: "other", project: { id: "other-project" }, participant: { id: "other", nickname: "다른 지원자" } },
  ], nextCursor: null });
  const listener = vi.fn();
  window.addEventListener(OPEN_SUPPORT_CHAT, listener);
  try {
    mount(<ProjectSupportChats projectId="project" />);
    fireEvent.click(await screen.findByRole("button", { name: "지원자님에게 메시지 보내기" }));
    expect(screen.queryByText("다른 지원자")).toBeNull();
    expect(listener.mock.calls[0][0].detail.applicationId).toBe("actual-application");
  } finally { window.removeEventListener(OPEN_SUPPORT_CHAT, listener); }
});

test("unauthenticated management does not request private support conversations", () => {
  auth.status = "unauthenticated";
  mount(<ProjectSupportChats projectId="project" />);
  expect(screen.getByText("로그인 후 지원 대화를 확인해 주세요.")).toBeTruthy();
  expect(chatClient.listChats).not.toHaveBeenCalled();
});
