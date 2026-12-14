import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import MessageStatus from "./message-status.jsx";

afterEach(cleanup);
test("successful transmission alone never displays a read check", () => {
  const view = render(<MessageStatus state="sent" unreadCount={1} recipientCount={1} />);
  expect(screen.getByLabelText("상대방 안 읽음")).toBeTruthy();
  expect(view.container.querySelector("svg")).toBeNull();
  view.rerender(<MessageStatus state="read" unreadCount={0} recipientCount={1} />);
  expect(screen.getByLabelText("상대방 읽음").querySelector("svg")).toBeTruthy();
});

test("received messages distinguish my saved read position from an unknown or unread state", () => {
  const view = render(<MessageStatus incoming state="sent" />);
  expect(screen.getByLabelText("내가 안 읽음")).toBeTruthy();
  expect(view.container.querySelector("svg")).toBeNull();
  view.rerender(<MessageStatus incoming state="read" />);
  expect(screen.getByLabelText("내가 읽음").querySelector("svg")).toBeTruthy();
  view.rerender(<MessageStatus incoming state="unknown" />);
  expect(screen.getByLabelText("읽음 확인 중")).toBeTruthy();
  expect(view.container.querySelector("svg")).toBeNull();
});
