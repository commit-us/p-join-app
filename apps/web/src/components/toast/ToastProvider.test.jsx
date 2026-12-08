import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider, useToast } from "./ToastProvider";

function FeedbackButtons() {
  const showToast = useToast();
  return (
    <>
      <button type="button" onClick={() => showToast("알림을 삭제했습니다.")}>알림 삭제</button>
      <button type="button" onClick={() => showToast("일시적으로 저장할 수 없습니다.", { tone: "error" })}>
        저장 실패
      </button>
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("shows the newest toast at the bottom and dismisses each on its own timer", () => {
  vi.useFakeTimers();
  const { container } = render(<ToastProvider><FeedbackButtons /></ToastProvider>);
  const visibleTones = () => [...container.querySelectorAll("[data-tone]")]
    .map((toast) => toast.dataset.tone);
  const remove = screen.getByRole("button", { name: "알림 삭제" });
  remove.focus();
  fireEvent.click(remove);
  act(() => vi.advanceTimersByTime(1_000));
  fireEvent.click(screen.getByRole("button", { name: "저장 실패" }));

  expect(document.activeElement).toBe(remove);
  expect(visibleTones()).toEqual(["success", "error"]);
  expect(screen.getByRole("status").textContent).toContain("알림을 삭제했습니다.");
  expect(screen.getByRole("alert").textContent).toContain("일시적으로 저장할 수 없습니다.");

  act(() => vi.advanceTimersByTime(1_999));
  expect(visibleTones()).toEqual(["success", "error"]);

  act(() => vi.advanceTimersByTime(1));
  expect(visibleTones()).toEqual(["error"]);
  expect(screen.getByRole("status").textContent).toBe("");

  act(() => vi.advanceTimersByTime(1_000));
  expect(visibleTones()).toEqual([]);
  expect(screen.getByRole("alert").textContent).toBe("");
});
