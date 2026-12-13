import { AUTH_SESSION_QUERY_KEY } from "../auth/queries.js";

export const ME_BOOKMARKS_QUERY_KEY = ["bookmarks", "me"];

export function meBookmarksQueryKey(userId) {
  return [...ME_BOOKMARKS_QUERY_KEY, userId];
}

export function projectReactionMutationKey(userId) {
  return ["project-reactions", userId];
}

export function bookmarkMutationFilters(userId, projectId) {
  return {
    mutationKey: projectReactionMutationKey(userId),
    predicate: ({ state: { variables } }) =>
      variables?.reaction === "bookmark" && (projectId === undefined || variables.id === projectId),
  };
}

export function isCurrentReactionUser(queryClient, userId, sessionUser) {
  return Boolean(sessionUser)
    && (sessionUser.userId ?? sessionUser.id) === userId
    && queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user === sessionUser;
}

export function updateBookmarkListItem(query, projectId, isBookmarked) {
  const data = query?.state.data;
  if (!data) return undefined;

  let previous;
  const pages = data.pages.map(page => {
    const rows = page.data.map(project => {
      if (project.projectId !== projectId) return project;
      previous ??= project;
      if (project.isBookmarked === isBookmarked) return project;

      const updated = { ...project };
      if (isBookmarked === undefined) delete updated.isBookmarked;
      else updated.isBookmarked = isBookmarked;
      return updated;
    });
    return rows.some((row, index) => row !== page.data[index]) ? { ...page, data: rows } : page;
  });

  if (pages.some((page, index) => page !== data.pages[index])) {
    query.setState({ data: { ...data, pages } });
  }
  return previous;
}

export async function updateBookmarkListCache(queryClient, userId, projectId, isBookmarked, sessionUser) {
  if (!isCurrentReactionUser(queryClient, userId, sessionUser)) return;

  const filters = { queryKey: meBookmarksQueryKey(userId), exact: true };
  const cache = queryClient.getQueryCache();
  const query = cache.find(filters);
  if (!query) return;

  const otherBookmarkPending = queryClient.isMutating(bookmarkMutationFilters(userId)) > 1;
  await queryClient.cancelQueries(filters);
  if (!isCurrentReactionUser(queryClient, userId, sessionUser) || cache.find(filters) !== query) return;

  const previous = updateBookmarkListItem(query, projectId, isBookmarked);
  if (!otherBookmarkPending && (!query.state.data || (isBookmarked && previous === undefined))) {
    // A new card and its pagination position come from the server.
    await queryClient.resetQueries(filters);
    return;
  }
  await queryClient.invalidateQueries({ ...filters, refetchType: otherBookmarkPending ? "none" : "active" });
}
