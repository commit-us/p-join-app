import { afterEach, describe, expect, test, vi } from "vitest";
import { clearAuthenticated, markAuthenticated, wasAuthenticated } from "./session-state.js";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("authentication session marker", () => {
  test("stores and reads the optional authenticated marker", () => {
    markAuthenticated();

    expect(wasAuthenticated()).toBe(true);
  });

  test("clears the optional authenticated marker", () => {
    markAuthenticated();
    clearAuthenticated();
    expect(wasAuthenticated()).toBe(false);
  });

  test("does not interrupt authentication when storage access is denied", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });

    expect(() => markAuthenticated()).not.toThrow();
    expect(wasAuthenticated()).toBe(false);
  });

  test("ignores storage method failures and treats a failed read as no marker", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });

    expect(() => markAuthenticated()).not.toThrow();
    expect(wasAuthenticated()).toBe(false);
  });
});
