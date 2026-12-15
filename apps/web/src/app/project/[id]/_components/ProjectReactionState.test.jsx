import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { meBookmarksQueryKey } from "../../../../lib/api/bookmark-cache";
import { projectListQueryKey } from "../../../../lib/api/project-list-query-keys";
import { projectLikeCountQueryKey, projectMyStateQueryKey } from "../../../../lib/api/projects";
import { updateProjectDetailReactionCache } from "../../../../lib/api/project-reaction-cache";
import { AUTH_SESSION_QUERY_KEY } from "../../../../lib/auth/queries";
import QueryProvider, { createQueryClient } from "../../../../providers/QueryProvider";
import ProjectReactionState from "./ProjectReactionState";

const { sessionUser, readReactionState, saveReaction, push, useAuthSession } = vi.hoisted(() => ({
  sessionUser: { userId: "user-1" },
  readReactionState: vi.fn(),
  saveReaction: vi.fn(),
  push: vi.fn(),
  useAuthSession: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../../../components/auth-session", () => ({ useAuthSession }));
vi.mock("../../_components/LoginPromptDialog", () => ({
  default: ({ reaction, onLogin }) =>
    reaction ? <button type="button" onClick={onLogin}>로그인하기</button> : null,
}));
vi.mock("../../../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("../../../../lib/api/projects", async (importOriginal) => ({
  ...await importOriginal(),
  getProjectMyState: readReactionState,
  updateProjectReaction: saveReaction,
}));

beforeEach(() => {
  useAuthSession.mockReturnValue({ status: "authenticated", user: sessionUser });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.resetAllMocks();
});

test("enables the detail buttons after each save and applies list updates in order", async () => {
  const client = createQueryClient();
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  client.setQueryData(["project-my-state", sessionUser.userId, "project-1"], {
    isLiked: false,
    isBookmarked: false,
  });
  const scope = { status: "authenticated", userId: sessionUser.userId };
  const filters = { q: "", sort: "latest", recruitmentStatus: "all" };
  const listKey = projectListQueryKey(scope, filters, []);
  const oldList = { pages: [{ items: [{ id: "project-1", isLiked: false, likeCount: 0 }] }], pageParams: [null] };
  let finishListRead;
  const pendingListData = new Promise(resolve => { finishListRead = resolve; });
  client.setQueryData(listKey, oldList);
  const listRead = client.fetchQuery({ queryKey: listKey, queryFn: () => pendingListData });

  let finishFirstSave;
  saveReaction.mockReturnValueOnce(new Promise(resolve => { finishFirstSave = resolve; }));
  saveReaction.mockResolvedValueOnce({ isLiked: false, likeCount: 0 });
  render(
    <QueryProvider client={client}>
      <ProjectReactionState projectId="project-1" likeCount={0} />
    </QueryProvider>,
  );

  const likeButton = screen.getByRole("button", { name: /좋아요/ });
  fireEvent.click(likeButton);
  await waitFor(() => {
    expect(saveReaction).toHaveBeenCalledTimes(1);
    expect(saveReaction.mock.calls[0][0]).toEqual(expect.objectContaining({ active: true }));
    expect(likeButton.disabled).toBe(true);
  });

  await act(async () => { finishFirstSave({ isLiked: true, likeCount: 1 }); });
  await waitFor(() => expect(likeButton.disabled).toBe(false));
  expect(client.getQueryState(listKey).fetchStatus).toBe("fetching");

  fireEvent.click(likeButton);
  await waitFor(() => {
    expect(saveReaction).toHaveBeenCalledTimes(2);
    expect(saveReaction.mock.calls[1][0]).toEqual(expect.objectContaining({ active: false }));
    expect(likeButton.disabled).toBe(false);
  });

  const observedLikes = [];
  const listQuery = client.getQueryCache().find({ queryKey: listKey, exact: true });
  const unsubscribe = client.getQueryCache().subscribe(({ query }) => {
    if (query !== listQuery) return;
    observedLikes.push(query.state.data?.pages[0].items[0].isLiked);
  });

  try {
    await act(async () => {
      finishListRead(oldList);
      await listRead;
    });
    await waitFor(() => {
      const likedAt = observedLikes.indexOf(true);
      expect(likedAt).toBeGreaterThanOrEqual(0);
      expect(observedLikes.slice(likedAt + 1)).toContain(false);
      expect(client.getQueryData(listKey)).toEqual(oldList);
    });
  } finally {
    unsubscribe();
  }
});

test.each([
  ["like", /좋아요/, { isLiked: true, likeCount: 1 }],
  ["bookmark", "북마크", { isBookmarked: true }],
])("registers %s once on returning from login", async (kind, label, result) => {
  const client = createQueryClient();
  const view = (
    <QueryProvider client={client}>
      <ProjectReactionState projectId="project-1" likeCount={0} />
    </QueryProvider>
  );
  const detailUrl = "/project/project-1?from=list#top";
  useAuthSession.mockReturnValue({ status: "unauthenticated", user: null });
  window.history.replaceState(null, "", detailUrl);
  const initial = render(view);

  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "로그인하기" }));
  expect(saveReaction).not.toHaveBeenCalled();

  const loginUrl = new URL(push.mock.lastCall[0], window.location.origin);
  const returnTo = loginUrl.searchParams.get("returnTo");
  expect(loginUrl.pathname).toBe("/login");
  expect(new URL(returnTo, window.location.origin).searchParams.has("reactionIntent")).toBe(true);
  initial.unmount();

  let finishStateRead;
  readReactionState.mockReturnValueOnce(new Promise(resolve => { finishStateRead = resolve; }));
  saveReaction.mockResolvedValueOnce(result);
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  useAuthSession.mockReturnValue({ status: "authenticated", user: sessionUser });
  window.history.replaceState(null, "", returnTo);
  const returned = render(view);
  await waitFor(() => expect(readReactionState).toHaveBeenCalledOnce());
  expect(saveReaction).not.toHaveBeenCalled();

  await act(async () => { finishStateRead({ isLiked: false, isBookmarked: false }); });
  await waitFor(() => {
    expect(saveReaction).toHaveBeenCalledTimes(1);
    expect(saveReaction.mock.calls[0][0]).toEqual(expect.objectContaining({
      id: "project-1", reaction: kind, active: true,
    }));
    expect(screen.getByRole("button", { name: label }).getAttribute("aria-pressed")).toBe("true");
  });
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(detailUrl);

  returned.unmount();
  window.history.replaceState(null, "", returnTo);
  render(view);
  expect(window.location.search).toBe("?from=list");
  expect(saveReaction).toHaveBeenCalledOnce();
});

test.each([
  { reaction: "like", previous: false, active: true, result: { isLiked: true, likeCount: 8 }, count: 8 },
  { reaction: "like", previous: true, active: false, result: { isLiked: false, likeCount: 0 }, count: 0 },
  { reaction: "bookmark", previous: false, active: true, result: { isBookmarked: true }, count: 7 },
])("shows the saved list $reaction state and count in the detail", async ({ reaction, previous, active, result, count }) => {
  const client = createQueryClient();
  const projectId = "project-1";
  const scope = { status: "authenticated", userId: sessionUser.userId };
  const stateKey = projectMyStateQueryKey(scope.userId, projectId);
  const otherStateKey = projectMyStateQueryKey("another-user", projectId);
  const previousState = {
    isLiked: reaction === "like" ? previous : true,
    isBookmarked: reaction === "bookmark" ? previous : true,
  };
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  client.setQueryData(stateKey, previousState);
  client.setQueryData(otherStateKey, previousState);
  const previousUpdatedAt = client.getQueryState(stateKey).dataUpdatedAt;

  await updateProjectDetailReactionCache(client, { id: projectId, reaction, scope }, result, sessionUser);

  render(
    <QueryProvider client={client}>
      <ProjectReactionState projectId={projectId} likeCount={7} />
    </QueryProvider>,
  );

  expect(screen.getByRole("button", { name: "좋아요 " + count + "개" })).toBeTruthy();
  const changedButton = screen.getByRole("button", { name: reaction === "like" ? /좋아요/ : "북마크" });
  expect(changedButton.getAttribute("aria-pressed")).toBe(String(active));
  expect(client.getQueryData(projectLikeCountQueryKey(projectId))).toBe(result.likeCount);
  expect(client.getQueryData(otherStateKey)).toEqual(previousState);
  expect(client.getQueryState(stateKey).dataUpdatedAt).toBe(previousUpdatedAt);
});

test("cancels a detail read started before the list save", async () => {
  const client = createQueryClient();
  const id = "project-1";
  const scope = { status: "authenticated", userId: sessionUser.userId };
  const stateKey = projectMyStateQueryKey(scope.userId, id);
  const staleState = { isLiked: false, isBookmarked: false };
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  client.setQueryData(stateKey, staleState);
  let finishOldRead;
  let oldSignal;
  const oldRead = client.fetchQuery({
    queryKey: stateKey,
    queryFn: ({ signal }) => {
      oldSignal = signal;
      return new Promise(resolve => { finishOldRead = resolve; });
    },
  }).catch(() => {});

  await updateProjectDetailReactionCache(
    client, { id, reaction: "like", scope }, { isLiked: true, likeCount: 1 }, sessionUser,
  );
  expect(oldSignal.aborted).toBe(true);
  finishOldRead(staleState);
  await oldRead;
  expect(client.getQueryData(stateKey)).toEqual({ isLiked: true, isBookmarked: false });
});

test("updates the cached dashboard bookmarks after removing a bookmark in the detail", async () => {
  const client = createQueryClient();
  const projectId = "project-1";
  const bookmarkKey = meBookmarksQueryKey(sessionUser.userId);
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  client.setQueryData(projectMyStateQueryKey(sessionUser.userId, projectId), {
    isLiked: false,
    isBookmarked: true,
  });
  client.setQueryData(bookmarkKey, {
    pages: [{ data: [{ projectId }, { projectId: "project-2" }], meta: { nextCursor: null } }],
    pageParams: [null],
  });
  saveReaction.mockResolvedValueOnce({ isBookmarked: false });

  render(
    <QueryProvider client={client}>
      <ProjectReactionState projectId={projectId} likeCount={0} />
    </QueryProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "북마크" }));
  await waitFor(() => {
    expect(client.getQueryData(bookmarkKey).pages[0].data).toEqual([
      { projectId, isBookmarked: false }, { projectId: "project-2" },
    ]);
    expect(client.getQueryState(bookmarkKey).isInvalidated).toBe(true);
    expect(screen.getByRole("button", { name: "북마크" }).disabled).toBe(false);
  });
});

test("S02 reuses reaction state for 30 seconds and collects it after 3 inactive minutes", async () => {
  vi.useFakeTimers();
  const client = createQueryClient();
  const stateKey = projectMyStateQueryKey(sessionUser.userId, "project-1");
  const view = (
    <QueryProvider client={client}>
      <ProjectReactionState projectId="project-1" likeCount={0} />
    </QueryProvider>
  );
  readReactionState.mockResolvedValue({ isLiked: false, isBookmarked: false });

  try {
    const initial = render(view);
    const query = client.getQueryCache().find({ queryKey: stateKey, exact: true });
    await act(async () => { await query.promise; });
    expect(readReactionState).toHaveBeenCalledTimes(1);
    initial.unmount();

    vi.advanceTimersByTime(29_999);
    const fresh = render(view);
    expect(readReactionState).toHaveBeenCalledTimes(1);
    fresh.unmount();

    vi.advanceTimersByTime(1);
    const stale = render(view);
    await act(async () => { await query.promise; });
    expect(readReactionState).toHaveBeenCalledTimes(2);
    stale.unmount();

    vi.advanceTimersByTime(179_999);
    expect(client.getQueryData(stateKey)).toEqual({ isLiked: false, isBookmarked: false });
    vi.advanceTimersByTime(1);
    expect(client.getQueryState(stateKey)).toBeUndefined();
  } finally {
    cleanup();
    client.clear();
    vi.useRealTimers();
  }
});

test("S02 suppresses mount, focus and reconnect refetches during a reaction save", async () => {
  const client = createQueryClient();
  const stateKey = projectMyStateQueryKey(sessionUser.userId, "project-1");
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: sessionUser, expired: false });
  client.setQueryData(stateKey, { isLiked: false, isBookmarked: false });
  readReactionState.mockResolvedValue({ isLiked: true, isBookmarked: false });
  let finishSave;
  saveReaction.mockReturnValueOnce(new Promise(resolve => { finishSave = resolve; }));

  const view = (
    <QueryProvider client={client}>
      <ProjectReactionState projectId="project-1" likeCount={0} />
    </QueryProvider>
  );
  const markStale = () => client.setQueryData(stateKey, client.getQueryData(stateKey), {
    updatedAt: Date.now() - 30_000,
  });

  try {
    const initial = render(view);
    const likeButton = screen.getByRole("button", { name: /좋아요/ });
    fireEvent.click(likeButton);
    await waitFor(() => {
      expect(saveReaction).toHaveBeenCalledTimes(1);
      expect(likeButton.disabled).toBe(true);
    });
    await act(async () => { markStale(); });

    await act(async () => {
      client.getQueryCache().onFocus();
      client.getQueryCache().onOnline();
    });
    expect(readReactionState).not.toHaveBeenCalled();

    initial.unmount();
    render(view);
    expect(readReactionState).not.toHaveBeenCalled();

    await act(async () => { finishSave({ isLiked: true, likeCount: 1 }); });
    await waitFor(() => expect(screen.getByRole("button", { name: /좋아요/ }).disabled).toBe(false));
    await act(async () => {
      markStale();
      client.getQueryCache().onFocus();
    });
    expect(readReactionState).toHaveBeenCalledTimes(1);
    await act(async () => {
      markStale();
      client.getQueryCache().onOnline();
    });
    expect(readReactionState).toHaveBeenCalledTimes(2);
  } finally {
    finishSave({ isLiked: true, likeCount: 1 });
    cleanup();
    client.clear();
  }
});
