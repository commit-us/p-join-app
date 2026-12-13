import { afterEach, describe, expect, test, vi } from "vitest";
import {
  changePassword,
  getProfile,
  login,
  signup,
  updateProfile,
  uploadProfileAvatar,
} from "./client.js";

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

  test.each([true, false])("retries a CSRF-rejected login exactly once (retry succeeds: %s)", async (retrySucceeds) => {
    const token = (csrfToken) => Response.json({ data: { csrfToken } });
    const rejected = () => Response.json({ error: { code: "INVALID_CSRF_TOKEN" } }, { status: 403 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(token("old-token"))
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(token("current-token"))
      .mockResolvedValueOnce(retrySucceeds ? Response.json({ data: { id: "user-1" } }) : rejected());
    vi.stubGlobal("fetch", fetchMock);

    const result = login("tester_1", "correct-password");
    if (retrySucceeds) await expect(result).resolves.toEqual({ data: { id: "user-1" } });
    else await expect(result).rejects.toMatchObject({ code: "INVALID_CSRF_TOKEN" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/auth/login", expect.objectContaining({
      headers: expect.objectContaining({ "X-CSRF-Token": "current-token" }),
      body: JSON.stringify({ loginId: "tester_1", password: "correct-password" }),
    }));
  });

  test("does not retry invalid credentials", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { csrfToken: "csrf-token" } }))
      .mockResolvedValueOnce(Response.json({ error: { code: "INVALID_CREDENTIALS" } }, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(login("tester_1", "wrong-password")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  test("reads and updates the current profile through the users API", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { nickname: "테스터" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { nickname: "새닉네임" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    await getProfile();
    await updateProfile({ nickname: "새닉네임", bio: null, websiteUrl: null });

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/users/me", expect.objectContaining({ cache: "no-store" }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/users/me", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ nickname: "새닉네임", bio: null, websiteUrl: null }),
    }));
  });

  test("passes an abort signal to the current profile request", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { id: "user-1", nickname: "테스터" },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await getProfile({ signal: controller.signal });

    expect(fetchMock).toHaveBeenCalledWith("/api/users/me", expect.objectContaining({
      signal: controller.signal,
    }));
  });

  test("uploads an avatar as multipart data without setting its content type", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { avatarUrl: "/avatar.webp" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["png"], "avatar.png", { type: "image/png" });

    await uploadProfileAvatar(file);

    const request = fetchMock.mock.calls[1][1];
    expect(fetchMock.mock.calls[1][0]).toBe("/api/users/me/avatar");
    expect(request.body).toBeInstanceOf(FormData);
    expect(request.body.get("image")).toBe(file);
    expect(request.headers["Content-Type"]).toBeUndefined();
  });

  test("changes the password with a protected PATCH request", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: "csrf-token" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await changePassword("old-password", "new-password");

    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/users/me/password", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ currentPassword: "old-password", newPassword: "new-password" }),
    }));
  });
});
