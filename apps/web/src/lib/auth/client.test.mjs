import { afterEach, describe, expect, test, vi } from "vitest";
import { login } from "./client.js";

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
});
