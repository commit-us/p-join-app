import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import MessageStatus from "./message-status.jsx";

afterEach(cleanup);
test("successful transmission alone never displays a read check", () => {
  const view = render(<MessageStatus state="sent" unreadCount={1} recipientCount={1} />);
  expect(screen.getByLabelText("전송됨")).toBeTruthy();
  expect(view.container.querySelector("svg")).toBeNull();
  view.rerender(<MessageStatus state="read" unreadCount={0} recipientCount={1} />);
  expect(screen.getByLabelText("읽음").querySelector("svg")).toBeTruthy();
});
