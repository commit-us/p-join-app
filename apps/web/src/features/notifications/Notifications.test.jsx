import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Link from "next/link";
import { NotificationBell, NotificationCenter } from "./Notifications";

const mocks = vi.hoisted(() => ({ items: [], push: vi.fn(), mutate: vi.fn(), request: vi.fn() }));
vi.mock("../../lib/auth/client", () => ({ authenticatedMutation: (...args) => mocks.request(...args) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }) => {
    const unread = mocks.items.filter(item => !item.readAt).length;
    const filter = queryKey.at(-1);
    const items = mocks.items.filter(item => filter !== "unread" && filter !== "read" || (filter === "unread" ? !item.readAt : item.readAt));
    return { data: filter === "count" ? { count: unread }
      : { items, total: items.length, counts: { all: mocks.items.length, unread, read: mocks.items.length - unread } } };
  },
  useMutation: options => ({ mutateAsync: async args => {
    await mocks.mutate(args);
    const result = await options.mutationFn(args);
    options.onSuccess?.(result, args);
    return result;
  } }),
}));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "owner" } }) }));

beforeEach(() => {
  mocks.mutate.mockResolvedValue({});
  mocks.request.mockResolvedValue({});
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); mocks.items.length = 0; vi.clearAllMocks(); vi.unstubAllGlobals(); });

test.each([1280, 360])("notification preview stays below the header and inside a %spx viewport", width => {
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    if (this.tagName === "HEADER") return { top: 0, bottom: 76 };
    if (this.tagName === "A") return width > 580
      ? { width: 90, left: width - 480, right: width - 390 }
      : { width: 0, left: 0, right: 0 };
    return this.getAttribute("role") === "dialog"
      ? { width: Math.min(Number.parseFloat(this.style.getPropertyValue("--notification-panel-width")) || 360, width - 24), height: 220 }
      : { top: 18, bottom: 58, left: width - 200, right: width - 160 };
  });
  render(<header><nav><Link href="/project">프로젝트 탐색</Link><NotificationBell userId="owner" /></nav></header>);
  const bell = screen.getByRole("button", { name: /^알림 ·/ });
  fireEvent.click(bell);
  const panel = screen.getByRole("dialog", { name: "알림" });
  const left = Number.parseFloat(panel.style.left);
  expect(panel.style.top).toBe("76px");
  expect(left).toBeGreaterThanOrEqual(8);
  expect(left + Math.min(width > 580 ? 320 : 360, width - 24)).toBeLessThanOrEqual(width - 8);
  if (width > 580) {
    expect(left).toBe(width - 480);
    expect(panel.style.getPropertyValue("--notification-panel-width")).toBe("320px");
  }
  expect(screen.getByText("새로운 알림이 없습니다.").parentElement.className).toContain("state");
  expect(screen.getByRole("link", { name: "전체 알림 보기" }).getAttribute("href")).toBe("/notifications");
  fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(bell.getAttribute("aria-expanded")).toBe("false");
});

test("the redesigned notification center keeps filtering, counts and read-all available", async () => {
  mocks.items.push(
    { id: "unread", message: "대기 중인 지원이 있습니다.", readAt: null, createdAt: "2026-12-15T00:00:00Z" },
    { id: "read", message: "확인한 지원 알림입니다.", readAt: "2026-12-15T01:00:00Z", createdAt: "2026-12-15T00:00:00Z" },
  );
  render(<NotificationCenter />);
  expect(screen.getByRole("region", { name: "알림 목록" })).toBeTruthy();
  expect(screen.getByText("확인한 지원 알림입니다.")).toBeTruthy();
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  const unreadFilter = screen.getByRole("tab", { name: "읽지 않음1" });
  fireEvent.click(unreadFilter);
  expect(unreadFilter.getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText("확인한 지원 알림입니다.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "전체 읽음" }));
  await waitFor(() => expect(mocks.mutate).toHaveBeenCalledWith({ action: "all", id: undefined }));
});

test("the center trash button opens checkboxes and deletes only selected read notifications", async () => {
  mocks.items.push(
    { id: "unread", message: "읽지 않은 알림", readAt: null, createdAt: "2026-12-15T00:00:00Z" },
    { id: "read", message: "읽은 알림", readAt: "2026-12-15T01:00:00Z", createdAt: "2026-12-15T00:00:00Z" },
    { id: "other", message: "다른 알림", readAt: "2026-12-15T01:00:00Z", createdAt: "2026-12-15T00:00:00Z" },
  );
  render(<NotificationCenter />);
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "알림 선택 삭제" }));
  expect(mocks.request).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox", { name: "읽지 않은 알림 선택" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "읽은 알림 선택", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "선택 삭제 (1)" }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalledExactlyOnceWith("/api/notifications/read", undefined, { method: "DELETE" }));
  await waitFor(() => expect(screen.queryByRole("checkbox")).toBeNull());
});

test("selection clears on tab changes and failed deletes remain selected for retry", async () => {
  mocks.items.push({ id: "read", message: "읽은 알림", readAt: "2026-12-15T01:00:00Z", createdAt: "2026-12-15T00:00:00Z" });
  render(<NotificationCenter />);
  fireEvent.click(screen.getByRole("button", { name: "알림 선택 삭제" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "읽은 알림 선택", exact: true }));
  mocks.request.mockRejectedValueOnce(new Error("삭제 실패"));
  fireEvent.click(screen.getByRole("button", { name: "선택 삭제 (1)" }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalled());
  expect(screen.getByRole("checkbox", { name: "읽은 알림 선택", exact: true }).checked).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "읽지 않음0" }));
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("the header preview has read actions without trash, delete buttons or checkboxes", () => {
  mocks.items.push({ id: "read", message: "읽은 알림", readAt: "2026-12-15T01:00:00Z", createdAt: "2026-12-15T00:00:00Z" });
  render(<NotificationBell userId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: /^알림 ·/ }));
  expect(screen.queryByRole("button", { name: /삭제/ })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText("읽은 알림")).toBeNull();
  expect(screen.getByText("새로운 알림이 없습니다.")).toBeTruthy();
});

test("marking a preview notification read removes it immediately and preserves it in the center", async () => {
  const item = { id: "notification", readAt: null, message: "지원이 승인되었습니다.", createdAt: "2026-12-15T00:00:00Z" };
  mocks.items.push(item);
  const view = render(<NotificationBell userId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: /^알림 ·/ }));
  expect(screen.getByText(item.message)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: `${item.message} 읽음 처리` }));
  await waitFor(() => expect(screen.queryByText(item.message)).toBeNull());
  expect(mocks.request).toHaveBeenCalledExactlyOnceWith("/api/notifications/notification/read", undefined, { method: "PATCH" });
  // The API retains the row and supplies readAt on the center's next query.
  item.readAt = "2026-12-15T01:00:00Z";
  view.rerender(<NotificationCenter />);
  expect(screen.getByText(item.message)).toBeTruthy();
  expect(screen.getByText("읽음")).toBeTruthy();
});

test("a failed read action leaves the notification available in the preview", async () => {
  mocks.items.push({ id: "notification", readAt: null, message: "읽지 않은 지원 알림", createdAt: "2026-12-15T00:00:00Z" });
  mocks.request.mockRejectedValueOnce(new Error("읽음 처리 실패"));
  render(<NotificationBell userId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: /^알림 ·/ }));
  fireEvent.click(screen.getByRole("button", { name: "읽지 않은 지원 알림 읽음 처리" }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalled());
  expect(screen.getByText("읽지 않은 지원 알림")).toBeTruthy();
});

test("opening a notification marks it read, closes the preview and navigates to its target", async () => {
  mocks.items.push({ id: "notification", readAt: null, message: "새 지원자가 프로젝트에 지원했습니다.",
    createdAt: "2026-12-15T00:00:00Z", targetUrl: "/dashboard?tab=applications" });
  render(<NotificationBell userId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: /^알림 ·/ }));
  fireEvent.click(screen.getByText("새 지원자가 프로젝트에 지원했습니다.").closest("button"));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard?tab=applications"));
  expect(mocks.mutate).toHaveBeenCalledWith({ action: "read", id: "notification" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a like notification marks read and opens the corresponding project detail", async () => {
  const targetUrl = "/project/00000000-0000-4000-8000-000000000001";
  mocks.items.push({ id: "like", readAt: null, message: "지원자님이 PJOIN 프로젝트를 좋아합니다.",
    createdAt: "2026-12-15T00:00:00Z", targetUrl });
  render(<NotificationBell userId="owner" />);
  fireEvent.click(screen.getByRole("button", { name: /^알림 ·/ }));
  fireEvent.click(screen.getByText("지원자님이 PJOIN 프로젝트를 좋아합니다.").closest("button"));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(targetUrl));
  expect(mocks.request).toHaveBeenCalledWith("/api/notifications/like/read", undefined, { method: "PATCH" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each(["https://example.com/project/00000000-0000-4000-8000-000000000001", "/project/not-a-uuid"])(
  "notification targets outside the allowed project paths are ignored: %s", targetUrl => {
    mocks.items.push({ id: "invalid", readAt: null, message: "잘못된 링크", createdAt: "2026-12-15T00:00:00Z", targetUrl });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByText("잘못된 링크").closest("button"));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  },
);
