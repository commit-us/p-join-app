import { afterEach, describe, expect, test, vi } from "vitest";
import { login, signup } from "./client.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("authentication client", () => {
  test("fetches a CSRF token before sending credentials", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "user-1" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    await login("tester_1", "correct-password");
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/auth/csrf-token", expect.objectContaining({
      cache: "no-store",
      credentials: "include",
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/auth/login", expect.objectContaining({
      method: "POST",
      credentials: "include",
      headers: expect.objectContaining({
        "Content-Type": "application/json",
        "X-CSRF-Token": "csrf-token",
      }),
      body: JSON.stringify({ loginId: "tester_1", password: "correct-password" }),
    }));
  });

  test("rejects an invalid CSRF response without sending credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(login("tester_1", "correct-password")).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test("sends all signup fields after fetching a CSRF token", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "user-1" } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const credentials = {
      loginId: "tester_1",
      password: "correct-password",
      email: "tester@example.com",
      nickname: "테스터",
    };
    await signup(credentials);

    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/auth/signup", expect.objectContaining({
      method: "POST",
      body: JSON.stringify(credentials),
      headers: expect.objectContaining({ "X-CSRF-Token": "csrf-token" }),
    }));
  });

  test("distinguishes a signup 503 from a CSRF token 503", async () => {
    const serviceFailure = () => new Response(JSON.stringify({
      error: { code: "SIGNUP_SESSION_FAILED", message: "unavailable" },
    }), { status: 503, headers: { "Content-Type": "application/json" } });
    const credentials = {
      loginId: "tester_1",
      password: "correct-password",
      email: "tester@example.com",
      nickname: "테스터",
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(serviceFailure()));
    const csrfError = await signup(credentials).catch((error) => error);
    expect(csrfError).toEqual(expect.objectContaining({ status: 503 }));
    expect(Object.hasOwn(csrfError, "accountMayExist")).toBe(false);

    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(serviceFailure()));
    await expect(signup(credentials)).rejects.toEqual(expect.objectContaining({
      accountMayExist: true,
    }));
  });
});
