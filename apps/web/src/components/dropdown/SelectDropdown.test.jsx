import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import SelectDropdown from "./SelectDropdown";

afterEach(cleanup);
const options = [{ value: "first", label: "첫 프로젝트" }, { value: "second", label: "다음 프로젝트" }];

function Example({ onChange }) {
  const [value, setValue] = useState("first");
  return <><SelectDropdown label="프로젝트 선택" options={options} value={value}
    onChange={(next) => { setValue(next); onChange(next); }} /><button>다른 작업</button></>;
}

test("keyboard selection keeps the chosen label, checked state and trigger focus", async () => {
  const user = userEvent.setup(), onChange = vi.fn();
  render(<Example onChange={onChange} />);
  const trigger = screen.getByRole("button", { name: "프로젝트 선택, 첫 프로젝트" });
  trigger.focus();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "첫 프로젝트" }));
  await user.keyboard("{End}{Enter}");
  expect(onChange).toHaveBeenCalledWith("second");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(trigger.textContent).toContain("다음 프로젝트");
  await user.click(trigger);
  expect(screen.getByRole("menuitemradio", { name: "다음 프로젝트" }).getAttribute("aria-checked")).toBe("true");
});

test("Escape restores focus; tab and outside clicks dismiss without changing selection", async () => {
  const user = userEvent.setup(), onChange = vi.fn();
  render(<Example onChange={onChange} />);
  const trigger = screen.getByRole("button", { name: "프로젝트 선택, 첫 프로젝트" });
  await user.click(trigger);
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(trigger);
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(trigger);
  await user.tab();
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(trigger);
  fireEvent.pointerDown(screen.getByRole("button", { name: "다른 작업" }));
  expect(screen.queryByRole("menu")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});
