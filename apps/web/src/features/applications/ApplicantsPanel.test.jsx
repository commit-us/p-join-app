import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ApplicantsPanel from "./ApplicantsPanel";
import { OPEN_SUPPORT_CHAT } from "../chat/open-chat.js";
import { bulkRejectApplications, getPendingApplicationIds, removeProjectMember } from "./api";

const { items, overview } = vi.hoisted(() => ({ items: [], overview: { project: null } }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }) => ({ data: queryKey[0] === "project-applicants"
    ? { items, total: items.length, counts: { all: items.length, member: 1, pending: 1 } }
    : queryKey[0] === "project-chat-unread" ? { unreadCount: 0 }
      : overview.project ?? { title: "PJOIN", lifecycleStatus: "active", recruitmentTarget: 5, memberCount: 2 } }),
}));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "owner" } }) }));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("./api", async importOriginal => ({ ...await importOriginal(),
  getPendingApplicationIds: vi.fn(), bulkRejectApplications: vi.fn(), removeProjectMember: vi.fn(),
}));
beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
});
afterEach(() => {
  cleanup(); items.length = 0; overview.project = null; vi.resetAllMocks();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

test("empty applicants are displayed within the table and the project status is beside its title", () => {
  render(<ApplicantsPanel projectId="project" />);
  const empty = screen.getByRole("status");
  expect(empty.textContent).toBe("현재 지원자가 없습니다.");
  expect(empty.parentElement.textContent).toContain("지원 코멘트");
  const heading = screen.getByRole("heading", { name: "PJOIN" });
  expect(heading.parentElement.textContent).toContain("모집 중");
  expect(screen.queryByText("지원자와 팀 현황을 확인하세요")).toBeNull();
  expect(screen.queryByText("승인 멤버")).toBeNull();
  expect(within(screen.getByLabelText("지원 상황판")).getByText("멤버", { exact: true })).toBeTruthy();
});

test("a passed recruitment deadline uses the closed status from project exploration", () => {
  overview.project = { title: "Closed project", lifecycleStatus: "active", recruitmentEndAt: "2020-01-01" };
  render(<ApplicantsPanel projectId="project" />);
  expect(screen.getByText("모집 마감").className).toContain("closed");
  expect(screen.queryByText("모집 중")).toBeNull();
});

test("selecting an applicant opens their profile cards with comment, skills and featured work", async () => {
  items.push({ id: "pending", applicationId: "application", status: "pending", comment: "함께 프로젝트를 만들고 싶습니다.\n프론트엔드를 담당할 수 있습니다.",
    createdAt: "2026-12-14T00:00:00Z", applicant: { userId: "applicant", nickname: "Applicant", bio: "프론트엔드 개발자입니다.",
      techStacks: ["React", "Next.js"], websiteUrl: "https://example.com/portfolio",
      githubProjects: [{ name: "pjoin", url: "https://github.com/example/pjoin", description: "팀 프로젝트 협업 서비스", language: "JavaScript" }],
    } });
  render(<ApplicantsPanel projectId="project" />);
  fireEvent.click(screen.getByRole("button", { name: "Applicant 지원자 프로필 보기", exact: true }));
  const dialog = await screen.findByRole("dialog", { name: "지원자 프로필" });
  expect(within(dialog).getByRole("region", { name: "지원 코멘트" }).textContent).toContain("함께 프로젝트를 만들고 싶습니다.");
  expect(within(dialog).getByRole("region", { name: "자기소개" }).textContent).toContain("프론트엔드 개발자입니다.");
  expect(within(dialog).getByRole("region", { name: "기술 스택" }).textContent).toContain("Next.js");
  expect(within(dialog).getByRole("link", { name: /pjoin/ }).getAttribute("href")).toBe("https://github.com/example/pjoin");
  expect(within(dialog).getByRole("link", { name: /포트폴리오 보기/ }).getAttribute("href")).toBe("https://example.com/portfolio");
  fireEvent.click(within(dialog).getAllByRole("button", { name: "닫기", exact: true }).at(-1));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("bulk rejection appears before sort only on all and pending tabs, with a member tab", () => {
  render(<ApplicantsPanel projectId="project" />);
  const bulk = screen.getByRole("button", { name: "전체거절" });
  const sort = screen.getByRole("button", { name: "정렬, 최신순" });
  expect(bulk.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(bulk.parentElement).toBe(sort.parentElement.parentElement);
  fireEvent.click(screen.getByRole("tab", { name: /^대기/ }));
  expect(screen.getByRole("button", { name: "전체거절" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: /^멤버/ }));
  expect(screen.queryByRole("button", { name: "전체거절" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: /^거절/ }));
  expect(screen.queryByRole("button", { name: "전체거절" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: /^전체/ }));
  expect(screen.getByRole("button", { name: "전체거절" })).toBeTruthy();
});

test("bulk confirmation targets pending applications and never removes a member", async () => {
  getPendingApplicationIds.mockResolvedValue({ applicationIds: ["pending-1", "pending-2"] });
  bulkRejectApplications.mockResolvedValue({ data: { rejectedCount: 2, skippedApplicationIds: [] } });
  render(<ApplicantsPanel projectId="project" />);
  fireEvent.click(screen.getByRole("button", { name: "전체거절" }));
  const dialog = await screen.findByRole("dialog", { name: "지원 전체거절" });
  expect(dialog.textContent).toContain("이 프로젝트의 대기 지원자 2명의 지원을 모두 거절할까요? 멤버는 추방되지 않습니다.");
  fireEvent.click(within(dialog).getByRole("button", { name: "전체거절" }));
  await vi.waitFor(() => expect(bulkRejectApplications).toHaveBeenCalledWith("project", ["pending-1", "pending-2"]));
  expect(removeProjectMember).not.toHaveBeenCalled();
});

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
    expect(within(rows[0]).getByRole("button", { name: "거절" }).className).toContain("reject");
    expect(within(rows[1]).getByRole("button", { name: "추방" }).className).toContain("destructive");
    expect(within(rows[1]).queryByRole("button", { name: "승인" })).toBeNull();
    expect(within(rows[1]).queryByRole("button", { name: "거절" })).toBeNull();
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Member님과 채팅" }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].detail).toMatchObject({ projectId: "project", participantId: "member" });
  } finally { window.removeEventListener(OPEN_SUPPORT_CHAT, listener); }
});
