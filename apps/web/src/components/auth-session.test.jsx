import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { meBookmarksQueryKey, updateBookmarkListCache } from "../lib/api/bookmark-cache";
import { updateProjectReactionCache } from "../lib/api/project-reaction-cache";
import { projectListQueryKey } from "../lib/api/project-list-query-keys";
import { AUTH_EXPIRED_EVENT } from "../lib/auth/navigation";
import { ApiClientError } from "../lib/api/client";
import { AUTH_SESSION_QUERY_KEY } from "../lib/auth/queries";
import { AUTH_SESSION_CHANGE_KEY } from "../lib/auth/session-sync";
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

import { AuthSessionCacheBridge, useAuthSession } from "./auth-session";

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
  test("a Google callback broadcasts the account change and preserves the destination", async () => {
    window.localStorage.removeItem(AUTH_SESSION_CHANGE_KEY);
    window.history.replaceState({}, "", "/dashboard?view=mine&pjoinGoogleSignedIn=1#projects");
    render(<QueryProvider><AuthSessionCacheBridge /></QueryProvider>);
    expect(window.localStorage.getItem(AUTH_SESSION_CHANGE_KEY)).toMatch(/^signed-in:/);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/dashboard?view=mine#projects");
    window.history.replaceState({}, "", "/");
  });

  test.each([
    ["history navigation", () => new PopStateEvent("popstate")],
    ["restoring a cached document", () => new PageTransitionEvent("pageshow", { persisted: true })],
  ])("rechecks a recently cached session after %s", async (_label, event) => {
    mocks.getCurrentUser.mockResolvedValueOnce({ data: { id: "user-a" } });
    const client = createQueryClient();
    const bookmarkKey = meBookmarksQueryKey("user-a");
    client.setQueryData(bookmarkKey, { pages: [], pageParams: [] });
    render(
      <QueryProvider client={client}>
        <AuthSessionCacheBridge />
        <SessionHarness />
      </QueryProvider>,
    );
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    mocks.getCurrentUser.mockRejectedValueOnce(new ApiClientError(401, "UNAUTHENTICATED", "expired"));
    act(() => window.dispatchEvent(event()));

    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    await vi.waitFor(() => expect(client.getQueryData(bookmarkKey)).toBeUndefined());
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  test("selected session data ignores profile edits and updates when the account changes", async () => {
    const client = createQueryClient();
    client.setQueryData(AUTH_SESSION_QUERY_KEY, {
      user: { id: "user-a", nickname: "A" },
      expired: false,
    });
    const onSelectedRender = vi.fn();
    const select = ({ user, expired }) => ({ user: user ? { id: user.id } : null, expired });

    function SelectedSession() {
      const { status, user } = useAuthSession({ select });
      return <p>{status}:{user?.id}</p>;
    }

    function FullSession() {
      const { user } = useAuthSession();
      return <p>{user?.nickname}</p>;
    }

    render(
      <QueryProvider client={client}>
        <React.Profiler id="selected-session" onRender={onSelectedRender}>
          <SelectedSession />
        </React.Profiler>
        <FullSession />
      </QueryProvider>,
    );
    expect(screen.getByText("authenticated:user-a")).toBeTruthy();
    const initialRenderCount = onSelectedRender.mock.calls.length;

    act(() => {
      client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-a", nickname: "B" }, expired: false });
    });

    expect(await screen.findByText("B")).toBeTruthy();
    expect(onSelectedRender).toHaveBeenCalledTimes(initialRenderCount);

    act(() => {
      client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-b", nickname: "C" }, expired: false });
    });

    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();
  });

  test("an opted-in page rechecks a fresh cached session when reopened", async () => {
    const client = createQueryClient();
    client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-a" }, expired: false });
    mocks.getCurrentUser.mockResolvedValueOnce({ data: { id: "user-a" } });
    let resolveBackgroundSession;
    mocks.getCurrentUser.mockImplementationOnce(() => new Promise(resolve => {
      resolveBackgroundSession = resolve;
    }));
    let rejectSession;
    mocks.getCurrentUser.mockImplementationOnce(() => new Promise((_, reject) => {
      rejectSession = reject;
    }));

    function RecheckingPage() {
      const { status, isCheckingOnEntry } = useAuthSession({ verifyOnEntry: true });
      return <p>{isCheckingOnEntry ? "rechecking" : status}</p>;
    }

    const view = (showPage) => (
      <QueryProvider client={client}>
        <SessionHarness />
        {showPage && <RecheckingPage />}
      </QueryProvider>
    );
    const { rerender } = render(view(true));
    expect(await screen.findByText("authenticated")).toBeTruthy();

    let backgroundRequest;
    act(() => {
      backgroundRequest = client.refetchQueries({ queryKey: AUTH_SESSION_QUERY_KEY });
    });
    expect(screen.getByText("authenticated")).toBeTruthy();
    expect(screen.queryByText("rechecking")).toBeNull();
    await act(async () => {
      resolveBackgroundSession({ data: { id: "user-a" } });
      await backgroundRequest;
    });

    rerender(view(false));
    rerender(view(true));

    expect(screen.getByText("rechecking")).toBeTruthy();
    expect(screen.queryByText("authenticated")).toBeNull();
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(3);
    await act(async () => rejectSession(new Error("Session request blocked")));
    expect(await screen.findByText("unavailable")).toBeTruthy();
  });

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

  test("logging out clears authentication, private profile and bookmark data", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    const client = createQueryClient();
    const profileQueryKey = currentProfileQueryKey("user-a");
    client.setQueryData(profileQueryKey, { id: "user-a", nickname: "A" });
    const bookmarkKey = meBookmarksQueryKey("user-a");
    client.setQueryData(bookmarkKey, { pages: [], pageParams: [] });
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "logout" }));

    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    expect(client.getQueryData(profileQueryKey)).toBeUndefined();
    expect(client.getQueryData(bookmarkKey)).toBeUndefined();
    expect(mocks.clearAuthenticated).toHaveBeenCalledOnce();
  });

  test("session expiration clears cached bookmarks", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    const client = createQueryClient();
    const bookmarkKey = meBookmarksQueryKey("user-a");
    client.setQueryData(bookmarkKey, { pages: [], pageParams: [] });
    render(
      <QueryProvider client={client}>
        <AuthSessionCacheBridge />
        <SessionHarness />
      </QueryProvider>,
    );
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    mocks.wasAuthenticated.mockReturnValue(true);
    mocks.getCurrentUser.mockRejectedValue(new ApiClientError(401, "UNAUTHENTICATED", "expired"));
    act(() => window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT)));

    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    expect(client.getQueryData(bookmarkKey)).toBeUndefined();
    expect(client.getQueryData(AUTH_SESSION_QUERY_KEY)?.expired).toBe(true);
  });

  test("a late unauthenticated response preserves a newer valid login", async () => {
    const user = userEvent.setup();
    mocks.getCurrentUser.mockResolvedValueOnce({ data: { id: "user-a" } });
    const client = createQueryClient();
    render(
      <QueryProvider client={client}>
        <AuthSessionCacheBridge />
        <SessionHarness />
      </QueryProvider>,
    );
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "login B" }));
    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();

    const bookmarkKey = meBookmarksQueryKey("user-b");
    const bookmarks = { pages: [], pageParams: [] };
    client.setQueryData(bookmarkKey, bookmarks);
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-b" } });
    await act(async () => window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT)));

    expect(client.getQueryData(AUTH_SESSION_QUERY_KEY)).toEqual({ user: { id: "user-b" }, expired: false });
    expect(client.getQueryData(bookmarkKey)).toEqual(bookmarks);
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  test("removes the previous user's private cache when the authenticated account changes", async () => {
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    const client = createQueryClient();
    const previousProfileQueryKey = currentProfileQueryKey("user-a");
    client.setQueryData(previousProfileQueryKey, { id: "user-a", nickname: "A" });
    const previousBookmarkKey = meBookmarksQueryKey("user-a");
    const currentBookmarkKey = meBookmarksQueryKey("user-b");
    const currentBookmarks = { pages: [], pageParams: [] };
    client.setQueryData(previousBookmarkKey, { pages: [], pageParams: [] });
    client.setQueryData(currentBookmarkKey, currentBookmarks);
    render(<QueryProvider client={client}><SessionHarness /></QueryProvider>);
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    act(() => {
      client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-b" }, expired: false });
    });

    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();
    await vi.waitFor(() => expect(client.getQueryData(previousProfileQueryKey)).toBeUndefined());
    expect(client.getQueryData(previousBookmarkKey)).toBeUndefined();
    expect(client.getQueryData(currentBookmarkKey)).toEqual(currentBookmarks);
  });

  test("rechecks a fresh session and drops the old account cache after a change in another tab", async () => {
    mocks.getCurrentUser.mockResolvedValueOnce({ data: { id: "user-a" } })
      .mockResolvedValueOnce({ data: { id: "user-b" } });
    const client = createQueryClient();
    const previousProfile = currentProfileQueryKey("user-a");
    client.setQueryData(previousProfile, { id: "user-a" });
    render(
      <QueryProvider client={client}>
        <AuthSessionCacheBridge />
        <SessionHarness />
      </QueryProvider>,
    );
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();

    act(() => window.dispatchEvent(new StorageEvent("storage", {
      key: AUTH_SESSION_CHANGE_KEY,
      newValue: "signed-in:another-tab",
    })));

    expect(await screen.findByText("authenticated:user-b")).toBeTruthy();
    await vi.waitFor(() => expect(client.getQueryData(previousProfile)).toBeUndefined());
    expect(mocks.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  test("same-account relogin discards earlier project and bookmark reads and reaction responses", async () => {
    const user = userEvent.setup();
    const client = createQueryClient();
    const scope = { status: "authenticated", userId: "user-a" };
    const conditions = { q: "", sort: "createdAt_desc", recruitmentStatus: "all" };
    const privateListKey = projectListQueryKey(scope, conditions, []);
    const publicListKey = projectListQueryKey({ status: "unauthenticated", userId: null }, conditions, []);
    const technologiesKey = ["project-tech-stacks", ""];
    const bookmarkKey = meBookmarksQueryKey("user-a");
    const latestBookmarks = { pages: [{ data: [{ projectId: "project-1" }], meta: { nextCursor: null } }], pageParams: [null] };
    const oldBookmarks = { pages: [{ data: [{ projectId: "project-2" }], meta: { nextCursor: null } }], pageParams: [null] };
    const latestPage = { pages: [{ items: [{ id: "project-1", isBookmarked: false }] }], pageParams: [null] };
    const oldPage = { pages: [{ items: [{ id: "project-1", isBookmarked: true }] }], pageParams: [null] };
    mocks.getCurrentUser.mockResolvedValue({ data: { id: "user-a" } });
    client.setQueryData(privateListKey, oldPage);
    client.setQueryData(publicListKey, latestPage);
    client.setQueryData(technologiesKey, []);
    client.setQueryData(bookmarkKey, oldBookmarks);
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

    let finishOldBookmarkRead;
    let oldBookmarkSignal;
    const oldBookmarkRead = client.fetchQuery({
      queryKey: bookmarkKey,
      queryFn: ({ signal }) => {
        oldBookmarkSignal = signal;
        return new Promise(resolve => { finishOldBookmarkRead = resolve; });
      },
    });

    await user.click(screen.getByRole("button", { name: "logout" }));
    expect(await screen.findByText("unauthenticated:none")).toBeTruthy();
    await Promise.all([oldRead, oldBookmarkRead]);
    expect(oldReadSignal.aborted).toBe(true);
    expect(oldBookmarkSignal.aborted).toBe(true);
    expect(client.getQueryData(privateListKey)).toBeUndefined();
    expect(client.getQueryData(bookmarkKey)).toBeUndefined();

    await user.click(screen.getByRole("button", { name: "login A" }));
    expect(await screen.findByText("authenticated:user-a")).toBeTruthy();
    expect(client.getQueryData(privateListKey)).toBeUndefined();
    client.setQueryData(privateListKey, latestPage);
    expect(client.getQueryData(bookmarkKey)).toBeUndefined();
    client.setQueryData(bookmarkKey, latestBookmarks);

    await act(async () => {
      finishOldRead(oldPage);
      finishOldBookmarkRead(oldBookmarks);
      await updateBookmarkListCache(client, "user-a", "project-1", false, previousUser);
      await updateProjectReactionCache(
        client,
        { id: "project-1", reaction: "bookmark", scope },
        { isBookmarked: true },
        previousUser,
      );
    });
    expect(client.getQueryData(privateListKey)).toEqual(latestPage);
    expect(client.getQueryData(bookmarkKey)).toEqual(latestBookmarks);
    expect(client.getQueryState(bookmarkKey).isInvalidated).toBe(false);
    expect(client.getQueryData(publicListKey)).toEqual(latestPage);
    expect(client.getQueryData(technologiesKey)).toEqual([]);
  });
});
