import { afterEach, expect, test } from "vitest";
import showScrollLockedDialog from "./showScrollLockedDialog";

const root = document.documentElement;

function createDialog() {
  const dialog = document.createElement("dialog");
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  return dialog;
}

afterEach(() => {
  root.removeAttribute("style");
});

test("keeps the page scroll locked until the last dialog closes", () => {
  root.style.setProperty("overflow-y", "scroll", "important");
  const first = createDialog();
  const second = createDialog();
  const closeFirst = showScrollLockedDialog(first);
  const closeSecond = showScrollLockedDialog(second);

  try {
    expect(root.style.overflowX).toBe("hidden");
    expect(root.style.overflowY).toBe("hidden");

    closeFirst();
    expect(root.style.overflowY).toBe("hidden");
  } finally {
    if (first.open) closeFirst();
    closeSecond();
  }

  expect(root.style.overflowX).toBe("");
  expect(root.style.overflowY).toBe("scroll");
  expect(root.style.getPropertyPriority("overflow-y")).toBe("important");
});
