import { beforeEach, describe, expect, test } from "vitest";
import {
  initializeInternalHistory,
  readPreviousInternalPath,
  recordInternalPath,
} from "./internal-history.js";

beforeEach(() => window.sessionStorage.clear());

describe("internal navigation history", () => {
  test("records only a verified in-app previous path", () => {
    initializeInternalHistory(window.sessionStorage, "/project");
    recordInternalPath(window.sessionStorage, "/project/123?tab=issues");
    expect(readPreviousInternalPath(window.sessionStorage)).toBe("/project");
  });

  test("clears stale history when the document did not come from P Join", () => {
    initializeInternalHistory(window.sessionStorage, "/project");
    recordInternalPath(window.sessionStorage, "/account");
    initializeInternalHistory(window.sessionStorage, "/does-not-exist", { continueSession: false });
    expect(readPreviousInternalPath(window.sessionStorage)).toBeNull();
  });

  test("never exposes external or malformed paths", () => {
    initializeInternalHistory(window.sessionStorage, "/project");
    for (const path of ["https://example.com", "//example.com", "/project/%5Cevil"]) {
      recordInternalPath(window.sessionStorage, path);
    }
    expect(readPreviousInternalPath(window.sessionStorage)).toBeNull();
  });
});
