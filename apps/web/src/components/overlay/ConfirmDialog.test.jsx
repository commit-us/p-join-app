import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ConfirmDialog from "./ConfirmDialog";

beforeEach(() => {
  const dialog = HTMLDialogElement.prototype;
  Object.defineProperties(dialog, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
});

afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

function SupportCancellation({ onConfirm }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>열기</button>
      <ConfirmDialog
        title="지원을 취소하시겠습니까?"
        description="현재 검토 대기 중인 지원입니다."
        confirmLabel="지원 취소"
        open={open}
        onOpenChange={setOpen}
        onConfirm={onConfirm}
      >
        <label>확인 메모<input defaultValue="" /></label>
      </ConfirmDialog>
    </>
  );
}

function clickBackdrop(dialog) {
  vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({ left: 50, right: 300, top: 50, bottom: 300 });
  const point = { button: 0, clientX: 10, clientY: 10 };
  fireEvent.pointerDown(dialog, point);
  fireEvent.click(dialog, point);
}

describe("ConfirmDialog", () => {
  test("omits the body container when there is no body or error", () => {
    render(<ConfirmDialog open title="지원 취소" confirmLabel="확인" onOpenChange={vi.fn()} onConfirm={vi.fn()} />);

    const layout = screen.getByRole("dialog").firstElementChild;
    expect(Array.from(layout.children, (element) => element.tagName)).toEqual(["HEADER", "FOOTER"]);
  });

  test("cancels without submitting and initially focuses the cancel button", () => {
    const confirm = vi.fn();
    render(<SupportCancellation onConfirm={confirm} />);

    const cancel = screen.getByRole("button", { name: "취소", exact: true });
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  test("dismisses on a backdrop click without submitting", () => {
    const confirm = vi.fn();
    render(<SupportCancellation onConfirm={confirm} />);

    clickBackdrop(screen.getByRole("dialog"));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  test("ignores repeated confirmation and dismissal during a request, then keeps input on failure", async () => {
    let rejectRequest;
    const pending = new Promise((_, reject) => { rejectRequest = reject; });
    const confirm = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(undefined);
    render(<SupportCancellation onConfirm={confirm} />);

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "유지할 메모" } });
    fireEvent.click(screen.getByRole("button", { name: "지원 취소" }));
    fireEvent.click(screen.getByRole("button", { name: "처리 중…" }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    clickBackdrop(screen.getByRole("dialog"));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeTruthy();

    await act(async () => rejectRequest(new Error("network failure")));
    expect(screen.getByRole("alert").textContent).toBe("처리하지 못했습니다. 다시 시도해 주세요.");
    expect(screen.getByRole("textbox").value).toBe("유지할 메모");

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "지원 취소" })));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("ignores an earlier request after closing and reopening the dialog", async () => {
    let resolveRequest;
    const pending = new Promise((resolve) => { resolveRequest = resolve; });
    const onOpenChange = vi.fn();
    const dialog = (open) => (
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title="지원 취소"
        confirmLabel="확인"
        onConfirm={() => pending}
      />
    );
    const { rerender } = render(dialog(true));
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    rerender(dialog(false));
    rerender(dialog(true));
    await act(async () => resolveRequest());

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
