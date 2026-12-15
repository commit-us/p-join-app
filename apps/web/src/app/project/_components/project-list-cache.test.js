import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { projectListQueryKey } from "../../../lib/api/project-list-query-keys.js";
import { getProjects } from "../../../lib/api/projects.js";
import { fetchProjectListPage, prepareProjectListFirstPage } from "./project-list-cache.js";

vi.mock("../../../lib/api/projects.js", () => ({ getProjects: vi.fn() }));

const conditions = { q: "", sort: "createdAt_desc", recruitmentStatus: "all" };
const scope = { status: "unauthenticated", userId: null };
const queryKey = projectListQueryKey(scope, conditions, []);
const filters = { queryKey, exact: true };
const firstResult = { items: [{ id: "first-project" }], nextCursor: "next-page" };
const nextResult = { items: [{ id: "next-project" }], nextCursor: null };

let client;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T00:00:00Z"));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  client.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function observeProjects() {
  return new InfiniteQueryObserver(client, {
    queryKey,
    initialPageParam: null,
    getNextPageParam: page => page.nextCursor ?? undefined,
    queryFn: ({ pageParam, signal }) => fetchProjectListPage({
      ...conditions, technologyIds: [], cursor: pageParam, signal,
    }),
    staleTime: 30_000,
  });
}

test("S01 keeps only the cached first page just before 30 seconds", () => {
  const firstPage = { ...firstResult, receivedAt: Date.now() - 29_999 };
  client.setQueryData(queryKey, { pages: [firstPage, nextResult], pageParams: [null, "next-page"] });
  const otherKey = projectListQueryKey(scope, { ...conditions, q: "other" }, []);
  const otherList = { pages: [firstPage, nextResult], pageParams: [null, "next-page"] };
  client.setQueryData(otherKey, otherList);

  prepareProjectListFirstPage(client, queryKey);

  expect(getProjects).not.toHaveBeenCalled();
  expect(client.getQueryData(queryKey)).toEqual({ pages: [firstPage], pageParams: [null] });
  expect(client.getQueryState(queryKey).dataUpdatedAt).toBe(firstPage.receivedAt);
  expect(client.getQueryData(otherKey)).toEqual(otherList);
});

test.each([
  { reason: "its first page is exactly 30 seconds old", age: 30_000, invalidated: false },
  { reason: "a fresh first page was invalidated", age: 1, invalidated: true },
])("S01 fetches from the first cursor when $reason", async ({ age, invalidated }) => {
  const firstPage = { ...firstResult, receivedAt: Date.now() - age };
  client.setQueryData(queryKey, { pages: [firstPage, nextResult], pageParams: [null, "next-page"] });
  const observer = observeProjects();
  const unsubscribe = observer.subscribe(() => {});
  getProjects.mockResolvedValueOnce(nextResult);

  try {
    if (invalidated) await client.invalidateQueries({ ...filters, refetchType: "none" });
    expect(getProjects).not.toHaveBeenCalled();

    prepareProjectListFirstPage(client, queryKey);
    await client.getQueryCache().find(filters).promise;

    expect(getProjects).toHaveBeenCalledTimes(1);
    expect(getProjects).toHaveBeenCalledWith(expect.objectContaining({ cursor: null }));
    expect(client.getQueryData(queryKey)).toEqual({
      pages: [{ ...nextResult, receivedAt: Date.now() }],
      pageParams: [null],
    });
  } finally {
    unsubscribe();
  }
});

test("S01 keeps the original first-page timestamp when a later cursor resolves", async () => {
  const receivedAt = Date.now();
  getProjects.mockResolvedValueOnce(firstResult).mockResolvedValueOnce(nextResult);
  const observer = observeProjects();

  await observer.refetch();
  vi.advanceTimersByTime(15_000);
  await observer.fetchNextPage();

  expect(getProjects.mock.calls.map(([options]) => options.cursor)).toEqual([null, "next-page"]);
  expect(client.getQueryData(queryKey)).toEqual({
    pages: [{ ...firstResult, receivedAt }, nextResult],
    pageParams: [null, "next-page"],
  });
  expect(client.getQueryState(queryKey).dataUpdatedAt).toBe(receivedAt + 15_000);
});

test("S01 cancels in-flight pagination before reusing the first page", async () => {
  const firstPage = { ...firstResult, receivedAt: Date.now() };
  client.setQueryData(queryKey, { pages: [firstPage], pageParams: [null] });
  let finishPage;
  getProjects.mockReturnValueOnce(new Promise(resolve => { finishPage = resolve; }));
  const observer = observeProjects();
  const pendingPage = observer.fetchNextPage();
  const [{ cursor, signal }] = getProjects.mock.calls[0];
  expect(cursor).toBe("next-page");
  expect(signal.aborted).toBe(false);

  prepareProjectListFirstPage(client, queryKey);
  expect(signal.aborted).toBe(true);

  finishPage(nextResult);
  await pendingPage;
  expect(client.getQueryData(queryKey)).toEqual({ pages: [firstPage], pageParams: [null] });
});
