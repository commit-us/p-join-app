import { isCurrentReactionUser } from "./bookmark-cache.js";
import { projectListLikesKey, projectListScopeKey } from "./project-list-query-keys.js";
import { projectLikeCountQueryKey, projectMyStateQueryKey } from "./projects.js";

const pendingReactionUpdates = new WeakMap();

export function updateProjectReactionCache(queryClient, variables, result, sessionUser) {
  let updates = pendingReactionUpdates.get(queryClient);
  if (!updates) {
    updates = new Map();
    pendingReactionUpdates.set(queryClient, updates);
  }

  // Apply saves for the same project in order even if the detail buttons are unlocked.
  const { id } = variables;
  const previous = updates.get(id);
  const applyUpdate = () => applyProjectReactionCache(queryClient, variables, result, sessionUser);
  const update = previous ? previous.then(applyUpdate, applyUpdate) : applyUpdate();
  updates.set(id, update);

  return update.finally(() => {
    if (updates.get(id) === update) updates.delete(id);
  });
}

async function applyProjectReactionCache(queryClient, { id, reaction, scope }, result, sessionUser) {
  if (!isCurrentReactionUser(queryClient, scope.userId, sessionUser)) return;

  const cache = queryClient.getQueryCache();
  const matchingQueries = { queryKey: projectListScopeKey(scope) };
  const inFlight = cache.findAll({ ...matchingQueries, fetchStatus: "fetching" })
    .map(query => query.promise);
  if (inFlight.length) {
    // Let older reads settle before applying the committed reaction.
    await Promise.allSettled(inFlight);
    if (!isCurrentReactionUser(queryClient, scope.userId, sessionUser)) return;
  }

  const changes = reaction === "like"
    ? { isLiked: result.isLiked, likeCount: result.likeCount }
    : { isBookmarked: result.isBookmarked };
  for (const query of cache.findAll(matchingQueries)) {
    const { data } = query.state;
    if (!data) continue;

    const pages = data.pages.map(page => {
      const index = page.items.findIndex(item => item.id === id);
      if (index === -1) return page;

      const item = page.items[index];
      if (Object.keys(changes).every(key => item[key] === changes[key])) return page;

      const items = [...page.items];
      items[index] = { ...item, ...changes };
      return { ...page, items };
    });
    if (pages.some((page, index) => page !== data.pages[index])) {
      // The response updates one card, so preserve the list's freshness and error state.
      query.setState({ data: { ...data, pages } });
    }
  }

  if (reaction === "like") {
    await queryClient.invalidateQueries({ queryKey: projectListLikesKey(scope) });
  }
}

export async function updateProjectDetailReactionCache(queryClient, { id, reaction, scope }, result, sessionUser) {
  if (!isCurrentReactionUser(queryClient, scope.userId, sessionUser)) return;

  if (reaction === "like") queryClient.setQueryData(projectLikeCountQueryKey(id), result.likeCount);

  const queryKey = projectMyStateQueryKey(scope.userId, id);
  const filters = { queryKey, exact: true };
  const cache = queryClient.getQueryCache();
  const query = cache.find(filters);
  if (!query) return;

  // Prevent a detail request started before the save from restoring the previous selection.
  await queryClient.cancelQueries(filters);
  if (!isCurrentReactionUser(queryClient, scope.userId, sessionUser) || cache.find(filters) !== query) return;

  if (!query.state.data) {
    await queryClient.invalidateQueries(filters);
    return;
  }

  const changes = reaction === "like" ? { isLiked: result.isLiked } : { isBookmarked: result.isBookmarked };
  query.setState({ data: { ...query.state.data, ...changes } });
}
