import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { updateProjectReactionCache } from "../app/project/_components/project-list-cache";
import { projectListQueryKey } from "../lib/api/project-list-query-keys";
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
      <button type="button" onClick={() => setAuthenticatedUser({ id: "user-a" })}>login A</button>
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

  test("same-account relogin discards earlier project reads and reaction responses", async () => {
    const user = userEvent.setup();
    const client = createQueryClient();
    const scope = { status: "authenticated", userId: "user-a" };
    const conditions = { q: "", sort: "createdAt_desc", recruitmentStatus: "all" };
    const privateListKey = projectListQueryKey(scope, conditions, []);
    const publicListKey = projectListQueryKey({ status: "unauthenticated", userId: null }, conditions, []);
    const technologiesKey = ["project-tech-stacks", ""];
    const latestPage = { pages: [{ items: [{ id: "project-1", isBookmarked: false }] }], pageParams: [null] };
    const oldPage = { pages: [{ items: [{ id: "project-1", isBookmarked: true }] }], pageParams: [null] };
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    client.setQueryData(privateListKey, oldPage);
    client.setQueryData(publicListKey, latestPage);
    client.setQueryData(technologiesKey, []);
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    const previousUser = client.getQueryData(AUTH_SESSION_QUERY_KEY).user;
    let finishOldRead;
    let oldReadSignal;
    const oldRead = client.fetchQuery({
      queryKey: privateListKey,
      queryFn: ({ signal }) => {
        oldReadSignal = signal;
        return new Promise(resolve => { finishOldRead = resolve; });
      },
    });

    await user.click(screen.getByRole("button", { name: "logout" }));
    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    await oldRead;
    expect(oldReadSignal.aborted).toBe(true);
    expect(client.getQueryData(privateListKey)).toBeUndefined();

    await user.click(screen.getByRole("button", { name: "login A" }));
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();
    expect(client.getQueryData(privateListKey)).toBeUndefined();
    client.setQueryData(privateListKey, latestPage);

    await act(async () => {
      finishOldRead(oldPage);
      await updateProjectReactionCache(
        client,
        { id: "project-1", reaction: "bookmark", scope },
        { isBookmarked: true },
        previousUser,
      );
    });
    expect(client.getQueryData(privateListKey)).toEqual(latestPage);
    expect(client.getQueryData(publicListKey)).toEqual(latestPage);
    expect(client.getQueryData(technologiesKey)).toEqual([]);
  });
});
