import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import ChatComposer from "./chat-composer.jsx";

afterEach(cleanup);

test("Enter sends once, while Shift+Enter and Korean IME composition do not submit", () => {
  const send = vi.fn();
  render(<ChatComposer draft="hello" onChange={() => {}} onSend={send} onFiles={() => {}} />);
  const input = screen.getByLabelText("메시지");
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "사진·파일 첨부" }).disabled).toBe(false);
});

test("emoji replaces the selected text without submitting and Escape dismisses a menu", () => {
  const send = vi.fn();
  function Harness() {
    const [draft, setDraft] = useState("hello world");
    return <ChatComposer draft={draft} onChange={setDraft} onSend={send} />;
  }
  render(<Harness />);
  const input = screen.getByLabelText("메시지");
  input.setSelectionRange(6, 11);
  fireEvent.click(screen.getByRole("button", { name: "이모지 선택" }));
  fireEvent.click(screen.getByRole("button", { name: "👍 삽입" }));
  expect(input.value).toBe("hello 👍");
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "코드 서식" }));
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("group", { name: "메시지 서식" })).toBeNull();
});

test("read-only composer disables emoji, formatting, attachment and submission", () => {
  const send = vi.fn();
  render(<ChatComposer draft="" onChange={() => {}} onSend={send} disabled sendDisabled readOnly />);
  expect(screen.getByLabelText("메시지").disabled).toBe(true);
  for (const name of ["이모지 선택", "코드 서식", "사진·파일 첨부", "보내기"]) {
    expect(screen.getByRole("button", { name }).disabled).toBe(true);
  }
  fireEvent.keyDown(screen.getByLabelText("메시지"), { key: "Enter", ctrlKey: true });
  expect(send).not.toHaveBeenCalled();
});
