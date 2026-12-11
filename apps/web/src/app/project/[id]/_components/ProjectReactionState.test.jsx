import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { projectListQueryKey } from "../../../../lib/api/project-list-query-keys";
import { AUTH_SESSION_QUERY_KEY } from "../../../../lib/auth/queries";
import QueryProvider, { createQueryClient } from "../../../../providers/QueryProvider";
import ProjectReactionState from "./ProjectReactionState";

const { sessionUser, saveReaction } = vi.hoisted(() => ({
  sessionUser: { userId: "user-1" },
  saveReaction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../../components/auth-session", () => ({
  useAuthSession: () => ({ status: "authenticated", user: sessionUser }),
}));
vi.mock("../../../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("../../../../lib/api/projects", async (importOriginal) => ({
  ...await importOriginal(),
  updateProjectReaction: saveReaction,
}));

afterEach(() => {
  cleanup();
  saveReaction.mockReset();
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
    expect(saveReaction).toHaveBeenCalledWith(expect.objectContaining({ active: true }));
    expect(likeButton.disabled).toBe(true);
  });

  await act(async () => { finishFirstSave({ isLiked: true, likeCount: 1 }); });
  await waitFor(() => expect(likeButton.disabled).toBe(false));
  expect(client.getQueryState(listKey).fetchStatus).toBe("fetching");

  fireEvent.click(likeButton);
  await waitFor(() => {
    expect(saveReaction).toHaveBeenNthCalledWith(2, expect.objectContaining({ active: false }));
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
