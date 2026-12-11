import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AUTH_EXPIRED_EVENT } from "../auth/navigation.js";
import { currentProfileQueryKey, currentProfileQueryOptions } from "./queries.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("currentProfileQueryOptions", () => {
  test("rejects a profile for a different user before writing it to the cache", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { id: "user-b", nickname: "사용자B" },
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const queryKey = currentProfileQueryKey("user-a");

    await expect(client.fetchQuery(currentProfileQueryOptions("user-a"))).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(client.getQueryData(queryKey)).toBeUndefined();
  });

  test("aborts an old profile request before a late 401 can expire the new session", async () => {
    const listener = vi.fn();
    window.addEventListener(AUTH_EXPIRED_EVENT, listener);
    let requestSignal;
    let deliverLateResponse;
    vi.stubGlobal("fetch", vi.fn((_path, options) => new Promise((resolve, reject) => {
      requestSignal = options.signal;
      options.signal.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      }, { once: true });
      deliverLateResponse = () => resolve(new Response(JSON.stringify({
        error: { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." },
      }), { status: 401, headers: { "Content-Type": "application/json" } }));
    })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const request = client.fetchQuery(currentProfileQueryOptions("user-a"));
    const rejectedRequest = expect(request).rejects.toBeTruthy();
    await vi.waitFor(() => expect(requestSignal).toBeInstanceOf(AbortSignal));

    await client.cancelQueries({ queryKey: currentProfileQueryKey("user-a"), exact: true });
    deliverLateResponse();
    await rejectedRequest;

    expect(requestSignal.aborted).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener(AUTH_EXPIRED_EVENT, listener);
  });
});
