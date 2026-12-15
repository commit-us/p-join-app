import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import BookmarkPanel from "./BookmarkPanel";
import { meBookmarksQueryKey } from "../../lib/api/bookmark-cache";
import { apiRequest } from "../../lib/api/client";
import { projectMyStateQueryKey } from "../../lib/api/projects";
import { AUTH_SESSION_QUERY_KEY } from "../../lib/auth/queries";

vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "user-1" } }) }));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("../../lib/api/client", async importOriginal => ({
  ...await importOriginal(),
  apiRequest: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function page(projectId, nextCursor) {
  return {
    data: [{ projectId, title: projectId, lifecycleStatus: "active" }],
    meta: { nextCursor },
  };
}

test("keeps loading near the end after a scroll without requiring another scroll event", async () => {
  const scrollRoot = document.scrollingElement ?? document.documentElement;
  vi.spyOn(scrollRoot, "scrollHeight", "get").mockReturnValue(1200);
  vi.spyOn(scrollRoot, "clientHeight", "get").mockReturnValue(600);
  const bounds = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 900 });
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    disconnect() {}
  });

  apiRequest
    .mockResolvedValueOnce(page("project-1", "second"))
    .mockResolvedValueOnce(page("project-2", "third"))
    .mockRejectedValueOnce(new Error("Failed to load the third page"));

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <BookmarkPanel>북마크 없음</BookmarkPanel>
    </QueryClientProvider>,
  );

  try {
    await screen.findByRole("link", { name: "project-1" });

    fireEvent.scroll(window);
    expect(apiRequest).toHaveBeenCalledTimes(1);

    bounds.mockReturnValue({ top: 700 });
    fireEvent.scroll(window);
    await screen.findByRole("link", { name: "project-2" });
    await waitFor(() => expect(apiRequest.mock.calls.map(([url]) => url)).toEqual([
      "/api/me/bookmarks?limit=6",
      "/api/me/bookmarks?limit=6&cursor=second",
      "/api/me/bookmarks?limit=6&cursor=third",
    ]));
    await screen.findByRole("alert");

    fireEvent.scroll(window);
    expect(apiRequest).toHaveBeenCalledTimes(3);

    apiRequest.mockResolvedValueOnce(page("project-3", null));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "다시 시도" })));
    await screen.findByRole("link", { name: "project-3" });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(apiRequest).toHaveBeenCalledTimes(4);
    expect(apiRequest.mock.calls[3][0]).toBe("/api/me/bookmarks?limit=6&cursor=third");
  } finally {
    view.unmount();
    client.clear();
  }
});

test("updates the cached project detail and retains the card after removing a bookmark", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const stateKey = projectMyStateQueryKey("user-1", "project-1");
  client.setQueryData(AUTH_SESSION_QUERY_KEY, { user: { id: "user-1" }, expired: false });
  client.setQueryData(stateKey, { isLiked: true, isBookmarked: true });
  apiRequest
    .mockResolvedValueOnce(page("project-1", null))
    .mockResolvedValueOnce({ data: { csrfToken: "token" } })
    .mockResolvedValueOnce({ data: { projectId: "project-1", isBookmarked: false } });

  const view = render(
    <QueryClientProvider client={client}>
      <BookmarkPanel>북마크 없음</BookmarkPanel>
    </QueryClientProvider>,
  );

  try {
    fireEvent.click(await screen.findByRole("button", { name: "북마크 해제" }));
    await waitFor(() => {
      expect(client.getQueryData(stateKey)).toEqual({ isLiked: true, isBookmarked: false });
      expect(screen.getByRole("button", { name: "북마크 등록" }).disabled).toBe(false);
    });
    expect(screen.getByRole("link", { name: "project-1" })).toBeTruthy();
    expect(apiRequest.mock.calls.map(([url]) => url)).toEqual([
      "/api/me/bookmarks?limit=6", "/api/auth/csrf-token", "/api/projects/project-1/bookmark",
    ]);
  } finally {
    view.unmount();
    client.clear();
  }
});

test("S06 reuses recent bookmarks and ignores focus and reconnect while stale", async () => {
  vi.useFakeTimers();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queryKey = meBookmarksQueryKey("user-1");
  const view = (
    <QueryClientProvider client={client}>
      <BookmarkPanel>북마크 없음</BookmarkPanel>
    </QueryClientProvider>
  );
  apiRequest.mockResolvedValue(page("project-1", null));

  try {
    const initial = render(view);
    const query = client.getQueryCache().find({ queryKey, exact: true });
    await act(async () => { await query.promise; });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    initial.unmount();

    vi.advanceTimersByTime(29_999);
    const fresh = render(view);
    expect(apiRequest).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
      client.getQueryCache().onFocus();
      client.getQueryCache().onOnline();
    });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    fresh.unmount();

    const stale = render(view);
    await act(async () => { await query.promise; });
    expect(apiRequest).toHaveBeenCalledTimes(2);
    stale.unmount();

    vi.advanceTimersByTime(179_999);
    expect(client.getQueryData(queryKey)?.pages).toEqual([page("project-1", null)]);
    vi.advanceTimersByTime(1);
    expect(client.getQueryState(queryKey)).toBeUndefined();
  } finally {
    cleanup();
    client.clear();
    vi.useRealTimers();
  }
});

test("S06 fetches invalidated bookmarks on return even when recently fetched", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queryKey = meBookmarksQueryKey("user-1");
  const view = (
    <QueryClientProvider client={client}>
      <BookmarkPanel>북마크 없음</BookmarkPanel>
    </QueryClientProvider>
  );
  apiRequest
    .mockResolvedValueOnce(page("project-1", null))
    .mockResolvedValueOnce(page("project-2", null));

  try {
    const initial = render(view);
    await screen.findByRole("link", { name: "project-1" });
    initial.unmount();

    await client.invalidateQueries({ queryKey, exact: true });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(queryKey).isInvalidated).toBe(true);

    render(view);
    await screen.findByRole("link", { name: "project-2" });
    expect(apiRequest.mock.calls.map(([url]) => url)).toEqual([
      "/api/me/bookmarks?limit=6", "/api/me/bookmarks?limit=6",
    ]);
    expect(client.getQueryState(queryKey).isInvalidated).toBe(false);
  } finally {
    cleanup();
    client.clear();
  }
});
