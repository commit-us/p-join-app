import React, { useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Popover from "./Popover";

let reportIntersection;
let requestFrame;

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { reportIntersection = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  requestFrame = vi.spyOn(document.defaultView, "requestAnimationFrame").mockReturnValue(1);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Example({ mode = "anchor", onBackgroundClick }) {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button ref={anchorRef} type="button" aria-expanded={open} onClick={() => setOpen(true)}>팝업 열기</button>
      <button type="button" onClick={onBackgroundClick}>배경 버튼</button>
      <Popover open={open} onOpenChange={setOpen} anchorRef={anchorRef} mode={mode} aria-label="팝업 예시">
        프로젝트 목록
      </Popover>
    </>
  );
}

test("repositions on page scroll and closes when the anchor leaves view", () => {
  render(<Example />);
  const anchor = screen.getByRole("button", { name: "팝업 열기" });
  const root = document.documentElement;
  vi.spyOn(root, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(root, "clientWidth", "get").mockReturnValue(900);
  const measureAnchor = vi.spyOn(anchor, "getBoundingClientRect")
    .mockReturnValueOnce({ top: 100, right: 100, bottom: 130, left: 20 })
    .mockReturnValue({ top: 60, right: 100, bottom: 90, left: 20 });

  fireEvent.click(anchor);
  const panel = screen.getByRole("dialog", { name: "팝업 예시" });
  expect(panel.style.top).toBe("138px");
  expect(root.style.overflowY).toBe("");

  fireEvent.scroll(document, { bubbles: true });
  expect(requestFrame).toHaveBeenCalledTimes(1);
  const [[reposition]] = requestFrame.mock.calls;
  act(() => reposition(0));
  expect(measureAnchor).toHaveBeenCalledTimes(2);
  expect(panel.style.top).toBe("98px");

  act(() => reportIntersection([{ isIntersecting: false, intersectionRatio: 0 }]));
  expect(screen.queryByRole("dialog", { name: "팝업 예시" })).toBeNull();
  expect(anchor.getAttribute("aria-expanded")).toBe("false");
  expect(root.style.overflowY).toBe("");
});

test("dismisses the anchored popup without blocking an outside click", () => {
  const onBackgroundClick = vi.fn();
  render(<Example onBackgroundClick={onBackgroundClick} />);
  fireEvent.click(screen.getByRole("button", { name: "팝업 열기" }));

  const background = screen.getByRole("button", { name: "배경 버튼" });
  fireEvent.pointerDown(background);
  fireEvent.click(background);

  expect(onBackgroundClick).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("keeps the viewport panel open during background interaction", () => {
  const onBackgroundClick = vi.fn();
  render(<Example mode="viewport" onBackgroundClick={onBackgroundClick} />);
  const anchor = screen.getByRole("button", { name: "팝업 열기" });
  fireEvent.click(anchor);

  const panel = screen.getByRole("dialog", { name: "팝업 예시" });
  const background = screen.getByRole("button", { name: "배경 버튼" });
  fireEvent.scroll(document, { bubbles: true });
  fireEvent.pointerDown(background);
  fireEvent.click(background);

  expect(onBackgroundClick).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog", { name: "팝업 예시" })).toBe(panel);
  expect(requestFrame).not.toHaveBeenCalled();
  expect(document.documentElement.style.overflowY).toBe("");
});

test("dismisses the focused popup with Escape and restores opener focus", () => {
  render(<Example />);
  const anchor = screen.getByRole("button", { name: "팝업 열기" });
  fireEvent.click(anchor);

  const panel = screen.getByRole("dialog", { name: "팝업 예시" });
  fireEvent.keyDown(panel, { key: "Escape" });

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(anchor);
});
