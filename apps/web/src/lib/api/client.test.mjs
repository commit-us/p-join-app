import { afterEach, describe, expect, test, vi } from "vitest";
import { AUTH_EXPIRED_EVENT } from "../auth/navigation.js";
import { ApiClientError, apiRequest } from "./client.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiRequest", () => {
  test("parses successful JSON and always includes credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { id: 1 } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/auth/me")).resolves.toEqual({ data: { id: 1 } });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", expect.objectContaining({
      credentials: "include",
    }));
  });

  test("rejects malformed successful responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not-json", { status: 200 })));
    await expect(apiRequest("/api/auth/me")).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  test("preserves the API error envelope and announces expired sessions", async () => {
    const listener = vi.fn();
    window.addEventListener(AUTH_EXPIRED_EVENT, listener);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code: "UNAUTHENTICATED",
        message: "로그인이 필요합니다.",
        requestId: "request-123",
      },
    }), { status: 401, headers: { "Content-Type": "application/json" } })));

    await expect(apiRequest("/api/private")).rejects.toEqual(expect.objectContaining({
      status: 401,
      code: "UNAUTHENTICATED",
      requestId: "request-123",
    }));
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener(AUTH_EXPIRED_EVENT, listener);
  });

  test("does not announce non-session 401 failures as expired sessions", async () => {
    const listener = vi.fn();
    window.addEventListener(AUTH_EXPIRED_EVENT, listener);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "INVALID_CREDENTIALS", message: "로그인 정보가 올바르지 않습니다." },
    }), { status: 401, headers: { "Content-Type": "application/json" } })));

    await expect(apiRequest("/api/auth/login")).rejects.toEqual(expect.objectContaining({
      status: 401,
      code: "INVALID_CREDENTIALS",
    }));
    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener(AUTH_EXPIRED_EVENT, listener);
  });

  test("preserves the field attached to validation errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "DUPLICATE_ACCOUNT", message: "이미 사용 중인 이메일입니다.", field: "email" },
    }), { status: 409, headers: { "Content-Type": "application/json" } })));

    await expect(apiRequest("/api/auth/signup", { method: "POST" })).rejects.toEqual(
      expect.objectContaining({
        status: 409,
        code: "DUPLICATE_ACCOUNT",
        field: "email",
      }),
    );
  });

  test("maps rejected fetches to a stable network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(apiRequest("/api/auth/me")).rejects.toEqual(expect.objectContaining({
      status: 0,
      code: "NETWORK_ERROR",
    }));
  });

  test("uses ApiClientError for typed failures", () => {
    expect(new ApiClientError(503, "SERVICE_UNAVAILABLE", "잠시 후 다시 시도해 주세요."))
      .toBeInstanceOf(Error);
  });
});
