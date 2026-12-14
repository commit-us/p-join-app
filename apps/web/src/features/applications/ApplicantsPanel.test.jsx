import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import ApplicantsPanel from "./ApplicantsPanel";
import { OPEN_SUPPORT_CHAT } from "../chat/open-chat.js";

const { items } = vi.hoisted(() => ({ items: [] }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }) => ({ data: queryKey[0] === "project-applicants"
    ? { items, total: items.length, counts: { all: items.length, member: 1, pending: 1 } }
    : queryKey[0] === "project-chat-unread" ? { unreadCount: 0 }
      : { title: "PJOIN", lifecycleStatus: "active", recruitmentTarget: 5, memberCount: 2 } }),
}));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "owner" } }) }));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
afterEach(() => { cleanup(); items.length = 0; });

test("pending applicants offer approve/reject/chat; members offer only remove/chat, including without an application", () => {
  items.push(
    { id: "pending", applicationId: "application", status: "pending", comment: "Application comment", createdAt: "2026-12-14T00:00:00Z",
      applicant: { userId: "applicant", nickname: "Applicant" } },
    { id: "member", applicationId: null, status: "member", comment: "Member comment", createdAt: "2026-12-14T00:00:00Z",
      applicant: { userId: "member", nickname: "Member" } },
  );
  const listener = vi.fn();
  window.addEventListener(OPEN_SUPPORT_CHAT, listener);
  try {
    render(<ApplicantsPanel projectId="project" />);
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByRole("button", { name: "승인" }).className).toContain("approve");
    expect(within(rows[0]).getByRole("button", { name: "거절" }).className).toContain("destructive");
    expect(within(rows[1]).getByRole("button", { name: "추방" }).className).toContain("destructive");
    expect(within(rows[1]).queryByRole("button", { name: "승인" })).toBeNull();
    expect(within(rows[1]).queryByRole("button", { name: "거절" })).toBeNull();
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Member님과 채팅" }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].detail).toMatchObject({ projectId: "project", participantId: "member" });
  } finally { window.removeEventListener(OPEN_SUPPORT_CHAT, listener); }
});
