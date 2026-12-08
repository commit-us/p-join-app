import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AUTH_SESSION_QUERY_KEY } from "../lib/auth/queries";
import { currentProfileQueryKey } from "../lib/profile/queries";
import QueryProvider, { createQueryClient } from "../providers/QueryProvider";

const mocks = vi.hoisted(() => ({
  clearAuthenticated: vi.fn(),
  getCurrentUser: vi.fn(),
  markAuthenticated: vi.fn(),
  wasAuthenticated: vi.fn(),
}));

vi.mock("../lib/auth/client", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("../lib/auth/session-state", () => ({
  clearAuthenticated: mocks.clearAuthenticated,
  markAuthenticated: mocks.markAuthenticated,
  wasAuthenticated: mocks.wasAuthenticated,
}));

import { useAuthSession } from "./auth-session";

function SessionHarness() {
  const { setAuthenticatedUser, setUnauthenticated, status, user } = useAuthSession();
  return (
    <>
      <p>{status}:{user?.id ?? "none"}</p>
      <button type="button" onClick={() => setAuthenticatedUser({ id: "user-b" })}>login B</button>
      <button type="button" onClick={() => setUnauthenticated()}>logout</button>
    </>
  );
}

beforeEach(() => {
  mocks.wasAuthenticated.mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("useAuthSession", () => {
  test("a stale session request cannot overwrite a newly authenticated user", async () => {
    const user = userEvent.setup();
    let resolveSession;
    mocks.getCurrentUser.mockReturnValue(new Promise((resolve) => { resolveSession = resolve; }));
    const client = createQueryClient();
    const profileQueryKey = currentProfileQueryKey("user-a");
    client.setQueryData(profileQueryKey, { id: "user-a", nickname: "A" });
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    await vi.waitFor(() => expect(mocks.getCurrentUser).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "login B" }));
    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();
    expect(client.getQueryData(profileQueryKey)).toBeUndefined();

    resolveSession({ data: { id: "user-a" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(client.getQueryData(AUTH_SESSION_QUERY_KEY)?.user?.id).toBe("user-b");
  });

  test("logging out clears authentication and private profile data", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    const client = createQueryClient();
    const profileQueryKey = currentProfileQueryKey("user-a");
    client.setQueryData(profileQueryKey, { id: "user-a", nickname: "A" });
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "logout" }));

    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    expect(client.getQueryData(profileQueryKey)).toBeUndefined();
    expect(mocks.clearAuthenticated).toHaveBeenCalledOnce();
  });

  test("removes the previous user's private cache when the authenticated account changes", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    const client = createQueryClient();
    const previousProfileQueryKey = currentProfileQueryKey("user-a");
    client.setQueryData(previousProfileQueryKey, { id: "user-a", nickname: "A" });
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    act(() => {
      client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-b" }, expired: false });
    });

    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();
    await vi.waitFor(() => expect(client.getQueryData(previousProfileQueryKey)).toBeUndefined());
  });
});
