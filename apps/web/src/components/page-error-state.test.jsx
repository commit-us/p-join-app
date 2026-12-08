import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiClientError } from "../lib/api/client.js";
import { initializeInternalHistory, recordInternalPath } from "../lib/navigation/internal-history.js";
import { PAGE_ERROR_KIND } from "../lib/api/page-error.js";

const mocks = vi.hoisted(() => ({
  router: { back: vi.fn(), refresh: vi.fn(), replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));

import PageErrorState, { ApiPageErrorState } from "./page-error-state";

beforeEach(() => {
  window.sessionStorage.clear();
  initializeInternalHistory(window.sessionStorage, "/dashboard");
  recordInternalPath(window.sessionStorage, "/project/missing?tab=issues#open");
  window.history.pushState({}, "", "/project/missing?tab=issues#open");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("PageErrorState", () => {
  test("matches the 404 recovery copy and actions", async () => {
    const user = userEvent.setup();
    render(<PageErrorState kind={PAGE_ERROR_KIND.NOT_FOUND} />);

    expect(screen.getByText("404")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "페이지를 찾을 수 없습니다" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "프로젝트 목록" }).getAttribute("href"))
      .toBe("/project");

    await user.click(screen.getByRole("button", { name: "이전 화면" }));
    expect(mocks.router.replace).toHaveBeenCalledWith("/dashboard");
  });

  test("builds a safe login return destination for a 401", async () => {
    const user = userEvent.setup();
    render(<PageErrorState kind={PAGE_ERROR_KIND.UNAUTHENTICATED} expired />);

    await user.click(screen.getByRole("button", { name: "로그인" }));
    const href = mocks.router.replace.mock.calls[0][0];
    const url = new URL(href, "https://pjoin.local");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("reason")).toBe("expired");
    expect(url.searchParams.get("returnTo")).toBe("/project/missing?tab=issues#open");
  });

  test("supports contextual 403 copy without hard-coding a member role", () => {
    render(
      <PageErrorState
        kind={PAGE_ERROR_KIND.FORBIDDEN}
        description="프로젝트 소유자만 이 화면을 열 수 있습니다."
      />,
    );

    expect(screen.getByText("403")).toBeTruthy();
    expect(screen.getByText("프로젝트 소유자만 이 화면을 열 수 있습니다.")).toBeTruthy();
  });

  test("uses a safe fallback when no previous page exists", async () => {
    const user = userEvent.setup();
    window.sessionStorage.clear();
    render(<PageErrorState kind={PAGE_ERROR_KIND.FORBIDDEN} backHref="/dashboard" />);

    await user.click(screen.getByRole("button", { name: "이전 화면" }));
    expect(mocks.router.replace).toHaveBeenCalledWith("/dashboard");
  });

  test("prevents duplicate retries while recovery is pending", async () => {
    let finishRetry;
    const onRetry = vi.fn(() => new Promise((resolve) => { finishRetry = resolve; }));
    render(<PageErrorState kind={PAGE_ERROR_KIND.TEMPORARY} onRetry={onRetry} />);

    const retry = screen.getByRole("button", { name: "다시 시도" });
    fireEvent.click(retry);
    fireEvent.click(retry);

    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "다시 시도 중" }).disabled).toBe(true);
    finishRetry();
    await waitFor(() => expect(screen.getByRole("button", { name: "다시 시도" }).disabled).toBe(false));
  });

  test("re-enables a synchronous Next.js retry when the error boundary remains", () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();
    render(<PageErrorState kind={PAGE_ERROR_KIND.TEMPORARY} onRetry={onRetry} />);

    const retry = screen.getByRole("button", { name: "다시 시도" });
    fireEvent.click(retry);
    fireEvent.click(retry);

    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "다시 시도 중" }).disabled).toBe(true);
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByRole("button", { name: "다시 시도" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(onRetry).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  test("re-enables router.refresh when the error screen remains", () => {
    vi.useFakeTimers();
    render(<PageErrorState kind={PAGE_ERROR_KIND.TEMPORARY} />);

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    fireEvent.click(screen.getByRole("button", { name: "다시 시도 중" }));
    expect(mocks.router.refresh).toHaveBeenCalledOnce();

    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  test("re-enables retry and records a synchronous recovery failure", () => {
    const error = new Error("retry failed");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <PageErrorState
        kind={PAGE_ERROR_KIND.TEMPORARY}
        onRetry={() => { throw error; }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(screen.getByRole("button", { name: "다시 시도" }).disabled).toBe(false);
    expect(errorLog).toHaveBeenCalledWith("오류 복구 요청 실패", error);
  });

  test("does not mislabel an unexpected 401 as a service outage", () => {
    render(
      <ApiPageErrorState
        error={new ApiClientError(401, "INVALID_CREDENTIALS", "invalid")}
      />,
    );

    expect(screen.getByText("401")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "요청을 처리할 수 없습니다" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  test("turns a typed API permission error into the 403 page state", () => {
    render(
      <ApiPageErrorState error={new ApiClientError(403, "FORBIDDEN", "forbidden")} />,
    );
    expect(screen.getByRole("heading", { name: "접근 권한이 없습니다" })).toBeTruthy();
  });
});
