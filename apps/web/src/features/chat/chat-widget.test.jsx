import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import ChatWidget from "./chat-widget.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const app = "application-1";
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
    listChats: vi.fn().mockResolvedValue({ items: [{ applicationId: app, project: { title: "PJOIN" },
      participant: { nickname: "지원자" }, unreadCount: 3, lastMessage: null }], nextCursor: null }),
    listMessages: vi.fn().mockResolvedValue({ items: [{ id: "m1", senderId: "other", sender: { nickname: "(알 수 없음)" },
      body: "<script>hello</script>", createdAt: "2026-12-07T00:00:00.000Z" }], nextCursor: null }),
    send: vi.fn(), read: vi.fn().mockResolvedValue({ unreadCount: 0 }),
  };
}
async function openChat(api) {
  render(<ChatWidget client={api} />);
  await waitFor(() => expect(api.currentUser).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "채팅 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: /지원자/ }));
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
  expect(await screen.findByRole("button", { name: /지원자/ })).toBeTruthy();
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
  expect(screen.queryByRole("button", { name: /지원자/ })).toBeNull();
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
  fireEvent.click(await screen.findByRole("button", { name: /지원자/ }));
  expect(screen.getByLabelText("메시지").value).toBe("돌아와서 작성");
});
