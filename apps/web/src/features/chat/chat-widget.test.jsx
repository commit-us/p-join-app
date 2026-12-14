import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import ChatWidget from "./chat-widget.js";
import OpenChatButton from "./open-chat-button.jsx";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
const app = "application-1";

test("SSE invalidation fetches new messages without waiting for the reconciliation timer", async () => {
  const api = client();
  let invalidate;
  const disconnect = vi.fn();
  api.subscribe = vi.fn((listener) => { invalidate = listener; return disconnect; });
  const view = render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await waitFor(() => expect(api.listMessages).toHaveBeenCalled());
  api.listMessages.mockResolvedValue({ items: [{ id: "sse-new", senderId: "other", sender: { nickname: "Peer" },
    body: "SSE live update", createdAt: "2026-12-15T00:00:00.000Z" }], nextCursor: null });
  await act(async () => invalidate());
  expect(await screen.findByText("SSE live update")).toBeTruthy();
  view.unmount();
  expect(disconnect).toHaveBeenCalled();
});

test.each(["application", "inquiry"])("%s chats hide internal identifiers below the header", async (kind) => {
  const api = client();
  const chat = { kind, applicationId: kind === "application" ? app : undefined,
    inquiryChatId: kind === "inquiry" ? "inquiry-internal-id" : undefined,
    project: { title: "PJOIN" }, participant: { nickname: "Peer" }, unreadCount: 0 };
  api.listChats.mockResolvedValue({ items: [chat], nextCursor: null });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Peer(?! 대화 메뉴)/ }));
  await waitFor(() => expect(api.listMessages).toHaveBeenCalled());
  const panel = screen.getByRole("dialog", { name: "채팅" });
  expect(panel.textContent).not.toContain(app);
  expect(panel.textContent).not.toContain("inquiry-internal-id");
  expect(panel.textContent).not.toContain("지원 ID");
  expect(panel.querySelector("header").textContent).toContain("Peer");
  expect(panel.querySelector("header").textContent).toContain("PJOIN");
});

test("both read indicators update only after their server confirmation and do not regress on a stale poll", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const api = client();
  const incoming = { id: "incoming", senderId: "other", sender: { nickname: "상대" }, body: "받은 메시지", readByMe: false, createdAt: "2026-12-07T00:00:00.000Z" };
  const own = { id: "own", senderId: "me", sender: { nickname: "나" }, body: "보낸 메시지", deliveryState: "sent", createdAt: "2026-12-07T00:01:00.000Z" };
  api.listMessages.mockResolvedValue({ items: [incoming, own], nextCursor: null });
  let acknowledge;
  api.read.mockImplementation(() => new Promise((resolve) => { acknowledge = resolve; }));
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("받은 메시지");
  expect(screen.getByLabelText("내가 안 읽음")).toBeTruthy();
  expect(screen.getByLabelText("상대방 안 읽음")).toBeTruthy();
  expect(api.read).not.toHaveBeenCalled();
  focused.mockReturnValue(true);
  fireEvent.focus(window);
  await waitFor(() => expect(api.read).toHaveBeenCalled());
  expect(screen.queryByLabelText("내가 읽음")).toBeNull();
  await act(async () => acknowledge({ lastReadMessageId: "own", unreadCount: 0 }));
  expect(screen.getByLabelText("내가 읽음")).toBeTruthy();
  expect(screen.getByLabelText("상대방 안 읽음")).toBeTruthy();
  api.listMessages.mockResolvedValue({ items: [incoming, { ...own, deliveryState: "read", unreadCount: 0 }], nextCursor: null });
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(screen.getByLabelText("내가 읽음")).toBeTruthy();
  expect(screen.getByLabelText("상대방 읽음")).toBeTruthy();
  api.listMessages.mockResolvedValue({ items: [incoming, own], nextCursor: null });
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(screen.getByLabelText("상대방 읽음")).toBeTruthy();
});

test.each(["network", "missing-pointer"])("an unconfirmed read save leaves received messages unread: %s", async (failure) => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const api = client();
  api.listMessages.mockResolvedValue({ items: [{ id: "incoming", senderId: "other", sender: { nickname: "상대" },
    body: "읽음 저장 실패 테스트", readByMe: false, createdAt: "2026-12-07T00:00:00.000Z" }], nextCursor: null });
  if (failure === "network") api.read.mockRejectedValue({ message: "연결 실패" });
  else api.read.mockResolvedValue({ unreadCount: 0 });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("읽음 저장 실패 테스트");
  fireEvent.focus(window);
  await screen.findByText(failure === "network" ? /읽음 저장 실패: 연결 실패/ : /읽음 저장 실패: 읽음 저장 응답을 확인할 수 없습니다/);
  expect(screen.getByLabelText("내가 안 읽음")).toBeTruthy();
  expect(screen.queryByLabelText("내가 읽음")).toBeNull();
});

test("a 40-message polling burst fills the gap while retaining the original older-history cursor", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const api = client();
  const rows = Array.from({ length: 60 }, (_, index) => ({ id: `m${index}`, senderId: "other",
    sender: { nickname: "상대" }, body: `message ${index}`, createdAt: new Date(2026, 0, 1, 0, 0, index).toISOString() }));
  api.listMessages.mockImplementation(async (_chat, before) => {
    const end = before ? rows.findIndex((message) => message.id === before) : rows.length;
    const start = Math.max(0, end - 30);
    return { items: rows.slice(start, end), nextCursor: start > 0 ? rows[start].id : null };
  });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("message 59");
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  for (let index = 60; index < 100; index++) rows.push({ id: `m${index}`, senderId: "other", sender: { nickname: "상대" },
    body: `message ${index}`, createdAt: new Date(2026, 0, 1, 0, 0, index).toISOString() });
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(api.listMessages).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible");
  await act(async () => { vi.advanceTimersByTime(5000); });
  await screen.findByText("message 99");
  for (let index = 60; index < 100; index++) expect(screen.getByText(`message ${index}`)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "이전 메시지 보기" }));
  await screen.findByText("message 0");
  expect(api.listMessages).toHaveBeenLastCalledWith(expect.objectContaining({ applicationId: app }), "m30");
  expect(document.querySelectorAll("article")).toHaveLength(100);
});
test("logged-out status recheck shows one login notice without an error banner", async () => {
  const api = client();
  api.currentUser.mockRejectedValue({ status: 401, code: "UNAUTHENTICATED" });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(screen.getByRole("button", { name: "로그인 상태 다시 확인" }));
  await waitFor(() => expect(api.currentUser).toHaveBeenCalledTimes(2));
  expect(screen.getAllByText("로그인 후 채팅을 이용해 주세요.")).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});
function client() {
  return {
    currentUser: vi.fn().mockResolvedValue({ id: "me" }),
    unread: vi.fn().mockResolvedValue({ unreadCount: 3 }),
    listChats: vi.fn().mockResolvedValue({ items: [{ kind: "application", applicationId: app, project: { title: "PJOIN" },
      participant: { nickname: "지원자" }, unreadCount: 3, lastMessage: null }], nextCursor: null }),
    openInquiryChat: vi.fn().mockResolvedValue({ kind: "inquiry", inquiryChatId: "inquiry-1",
      project: { id: "project", title: "PJOIN" }, participant: { id: "owner", nickname: "모집자" },
      unreadCount: 0, lastMessage: null }),
    listMessages: vi.fn().mockResolvedValue({ items: [{ id: "m1", senderId: "other", sender: { nickname: "(알 수 없음)" },
      body: "<script>hello</script>", createdAt: "2026-12-07T00:00:00.000Z" }], nextCursor: null }),
    send: vi.fn(), read: vi.fn().mockResolvedValue({ unreadCount: 0 }),
    leaveChat: vi.fn().mockResolvedValue({ left: true }),
    pinChat: vi.fn().mockResolvedValue({ pinned: true }),
  };
}

test("conversation menu confirms leaving, removes the conversation and preserves history until confirmed", async () => {
  const api = client();
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("<script>hello</script>");
  fireEvent.click(screen.getByRole("button", { name: "채팅방 메뉴" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "채팅방 나가기" }));
  expect(api.leaveChat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(screen.getByText("<script>hello</script>")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "채팅방 메뉴" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "채팅방 나가기" }));
  api.listChats.mockResolvedValue({ items: [], nextCursor: null });
  fireEvent.click(screen.getByRole("button", { name: "나가기", exact: true }));
  await screen.findByText("아직 대화가 없습니다.");
  expect(api.leaveChat).toHaveBeenCalledWith(expect.objectContaining({ applicationId: app }));
});

test("right-click and keyboard list menus expose personal pin and leave actions", async () => {
  const api = client();
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  const row = await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ });
  fireEvent.contextMenu(row, { clientX: 200, clientY: 300 });
  expect(screen.getByRole("menuitem", { name: "채팅방 나가기" })).toBeTruthy();
  const original = (await api.listChats()).items[0];
  api.listChats.mockResolvedValue({ items: [{ ...original, pinnedAt: "2026-12-12T00:00:00.000Z" }], nextCursor: null });
  fireEvent.click(screen.getByRole("menuitem", { name: "상단 고정", exact: true }));
  await screen.findByLabelText("상단 고정됨");
  expect(api.pinChat).toHaveBeenCalledWith(expect.objectContaining({ applicationId: app }), true);
  fireEvent.keyDown(screen.getByRole("button", { name: /^지원자(?! 대화 메뉴)/ }), { key: "F10", shiftKey: true });
  expect(screen.getByRole("menuitem", { name: "상단 고정 해제" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("menuitem", { name: "상단 고정 해제" }), { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
});

test("a peer closure received by polling disables sending and retains history and leave menu", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const api = client();
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("<script>hello</script>");
  api.listMessages.mockResolvedValue({ items: [], nextCursor: null, closedAt: "2026-12-12T00:00:00.000Z", closedById: "other" });
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(await screen.findByText(/상대방이 채팅을 종료했습니다/)).toBeTruthy();
  expect(screen.getByText("<script>hello</script>")).toBeTruthy();
  expect(screen.getByRole("textbox").disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "채팅방 메뉴" }));
  expect(screen.getByRole("menuitem", { name: "채팅방 나가기" })).toBeTruthy();
});
async function openChat(api) {
  render(<ChatWidget client={api} />);
  await waitFor(() => expect(api.currentUser).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("<script>hello</script>");
}
test("opens list and chat, renders text safely, closes without navigating or losing draft", async () => {
  const api = client(), href = window.location.href;
  await openChat(api);
  expect(screen.getByText("(알 수 없음)")).toBeTruthy();
  expect(document.querySelector("script")).toBeNull();
  fireEvent.change(screen.getByLabelText("메시지"), { target: { value: "작성 중" } });
  fireEvent.click(screen.getByRole("button", { name: "채팅 닫기" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  expect(screen.getByLabelText("메시지").value).toBe("작성 중");
  fireEvent.click(screen.getByRole("button", { name: "대화 목록으로" }));
  expect(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ })).toBeTruthy();
  expect(window.location.href).toBe(href);
});
test("failed send retry reuses clientMessageId and read-only error blocks new sends", async () => {
  const api = client();
  api.send.mockRejectedValueOnce({ message: "연결 실패" }).mockRejectedValueOnce({ code: "CHAT_READ_ONLY", message: "읽기 전용" });
  await openChat(api);
  fireEvent.change(screen.getByLabelText("메시지"), { target: { value: "hello" } });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
  fireEvent.click(await screen.findByRole("button", { name: "같은 메시지 재시도" }));
  await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
  expect(api.send.mock.calls[0][1]).toEqual(api.send.mock.calls[1][1]);
  await waitFor(() => expect(screen.getByLabelText("메시지").disabled).toBe(true));
});
test("unregistered API shows unavailable state without fabricated conversations", async () => {
  const api = client(); api.listChats.mockRejectedValue({ code: "NOT_FOUND" });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^지원자(?! 대화 메뉴)/ })).toBeNull();
});

test("a send completing while closed clears the draft on reopening", async () => {
  const api = client();
  let complete;
  api.send.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
  await openChat(api);
  fireEvent.change(screen.getByLabelText("메시지"), { target: { value: "전송 중 초안" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "보내기" }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
  fireEvent.click(screen.getByRole("button", { name: "채팅 닫기" }));
  complete({ id: "sent", applicationId: app, senderId: "me", sender: { nickname: "나" },
    body: "전송 중 초안", createdAt: "2026-12-07T00:01:00.000Z" });
  await waitFor(() => expect(screen.getByRole("button", { name: "채팅 열기" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  await waitFor(() => expect(screen.getByLabelText("메시지").value).toBe(""));
});

test("draft is retained after going back to the conversation list", async () => {
  const api = client();
  await openChat(api);
  fireEvent.change(screen.getByLabelText("메시지"), { target: { value: "돌아와서 작성" } });
  fireEvent.click(screen.getByRole("button", { name: "대화 목록으로" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  expect(screen.getByLabelText("메시지").value).toBe("돌아와서 작성");
});

test("a page button opens the authorized application and restores keyboard focus", async () => {
  const api = client();
  render(<><OpenChatButton applicationId={app} label="지원자에게 메시지 보내기" /><ChatWidget client={api} /></>);
  const trigger = screen.getByRole("button", { name: "지원자에게 메시지 보내기" });
  trigger.focus();
  fireEvent.click(trigger);
  await screen.findByText("<script>hello</script>");
  expect(api.listMessages).toHaveBeenCalledWith(expect.objectContaining({ applicationId: app }));
  fireEvent.click(screen.getByRole("button", { name: "채팅 닫기" }));
  expect(document.activeElement).toBe(trigger);
});

test("project owner button creates or opens a project inquiry before applying", async () => {
  const api = client();
  render(<><OpenChatButton projectId="project" participantId="new-owner" /><ChatWidget client={api} /></>);
  fireEvent.click(screen.getByRole("button", { name: "메시지 보내기" }));
  await screen.findByText("<script>hello</script>");
  expect(screen.queryByText("프로젝트 문의", { exact: true })).toBeNull();
  expect(api.openInquiryChat).toHaveBeenCalledWith("project", "new-owner");
  expect(api.listMessages).toHaveBeenCalledWith(expect.objectContaining({ inquiryChatId: "inquiry-1" }));
});

test("page chat button rechecks authentication and never loads messages for a logged-out user", async () => {
  const api = client();
  api.currentUser.mockRejectedValue({ status: 401 });
  render(<><OpenChatButton applicationId={app} /><ChatWidget client={api} /></>);
  fireEvent.click(screen.getByRole("button", { name: "메시지 보내기" }));
  await screen.findByText("로그인 후 채팅을 이용해 주세요.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(api.listChats).not.toHaveBeenCalled();
  expect(api.listMessages).not.toHaveBeenCalled();
});

test("own messages omit nickname and avatar while incoming messages retain both", async () => {
  const api = client();
  api.listMessages.mockResolvedValue({ items: [
    { id: "own", senderId: "me", sender: { nickname: "내 표시 이름", avatarUrl: "/own.webp" },
      body: "내 메시지", createdAt: "2026-12-07T00:00:00.000Z" },
    { id: "peer", senderId: "other", sender: { nickname: "상대 표시 이름", avatarUrl: "/peer.webp" },
      body: "상대 메시지", createdAt: "2026-12-07T00:01:00.000Z" },
  ], nextCursor: null });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  await screen.findByText("내 메시지");
  expect(screen.queryByText("내 표시 이름")).toBeNull();
  expect(document.querySelector('img[src="/own.webp"]')).toBeNull();
  expect(screen.getByText("상대 표시 이름")).toBeTruthy();
  expect(document.querySelector('img[src="/peer.webp"]')).toBeTruthy();
  expect(screen.getByText("내 메시지").closest("article").querySelector("time")).toBeTruthy();
});

test("real bubbles render inline code and fenced blocks alongside the sender's profile photo", async () => {
  const api = client();
  api.listMessages.mockResolvedValue({ items: [{ id: "formatted", senderId: "other",
    sender: { nickname: "상대", avatarUrl: "/uploads/test.webp" },
    body: "Use `npm.cmd`\n```js\nconst text = '<script>safe</script>';\n```", createdAt: "2026-12-07T00:00:00.000Z" }], nextCursor: null });
  render(<ChatWidget client={api} />);
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /^지원자(?! 대화 메뉴)/ }));
  expect(await screen.findByText("npm.cmd")).toHaveProperty("tagName", "CODE");
  expect(document.querySelector("pre code").textContent).toContain("<script>safe</script>");
  expect(document.querySelector("script")).toBeNull();
  expect(document.querySelector('img[src="/uploads/test.webp"]')).toBeTruthy();
});

test("attachment-only message retries reuse uploaded IDs and render private download links", async () => {
  const api = client();
  const file = { id: "attachment", name: "hello.txt", sizeBytes: 5, mediaType: "text/plain" };
  api.uploadAttachment = vi.fn().mockResolvedValue(file);
  api.removeAttachment = vi.fn();
  api.attachmentUrl = (_chat, id) => `/api/applications/${app}/attachments/${id}`;
  api.send.mockRejectedValueOnce({ message: "temporary network failure" }).mockResolvedValueOnce({
    id: "with-file", senderId: "me", sender: { nickname: "나" }, body: "첨부파일", attachments: [file], createdAt: "2026-12-07T00:01:00.000Z",
  });
  await openChat(api);
  fireEvent.change(screen.getByLabelText("첨부파일 선택"), { target: { files: [new File(["hello"], "hello.txt", { type: "text/plain" })] } });
  await screen.findByRole("button", { name: "hello.txt 첨부 취소" });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
  fireEvent.click(await screen.findByRole("button", { name: "같은 메시지 재시도" }));
  await screen.findByRole("link", { name: /hello.txt/ });
  expect(api.uploadAttachment).toHaveBeenCalledTimes(1);
  expect(api.send.mock.calls[0][1]).toEqual(api.send.mock.calls[1][1]);
  expect(api.send.mock.calls[0][1].attachmentIds).toEqual(["attachment"]);
});
