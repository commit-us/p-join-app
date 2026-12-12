import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import MessageBody from "./message-body.jsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("renders inline code, double-backtick code, bold and HTTP links without interpreting HTML", () => {
  render(<MessageBody body={'Use `npm.cmd` or ``a`b`` and **bold**. https://example.com\n<img src=x onerror=alert(1)> javascript:alert(1)'} />);
  expect([...document.querySelectorAll("code")].map((el) => el.textContent)).toEqual(["npm.cmd", "a`b"]);
  expect(document.querySelector("strong").textContent).toBe("bold");
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com");
  expect(screen.getByRole("link").getAttribute("rel")).toContain("noopener");
  expect(document.querySelector("img")).toBeNull();
  expect(screen.getByText(/<img src=x/)).toBeTruthy();
});

test("fenced code preserves indentation and HTML as text and copies only the exact code", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const code = 'function example() {\n  return "<script>text</script>";\n}';
  render(<MessageBody body={`설명\n\x60\x60\x60js\r\n${code.replaceAll("\n", "\r\n")}\r\n\x60\x60\x60\n끝`} />);
  expect(document.querySelector("pre code").textContent).toBe(code);
  expect(document.querySelector("script")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "js 코드 복사" }));
  await screen.findByText("복사됨");
  expect(writeText).toHaveBeenCalledWith(code);
});

test("unfinished fence remains code and clipboard errors are shown", async () => {
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  render(<MessageBody body={'```ts\nconst id: string = "1";'} />);
  expect(document.querySelector("pre code").textContent).toContain("const id: string");
  fireEvent.click(screen.getByRole("button", { name: "ts 코드 복사" }));
  expect(await screen.findByText(/복사 실패/)).toBeTruthy();
});
