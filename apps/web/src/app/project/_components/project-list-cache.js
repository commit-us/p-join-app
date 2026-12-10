import { projectListLikesKey, projectListScopeKey } from "../../../lib/api/project-list-query-keys.js";
import { AUTH_SESSION_QUERY_KEY } from "../../../lib/auth/queries.js";

export async function updateProjectReactionCache(queryClient, { id, reaction, scope }, result, sessionUser) {
  const currentUser = () => queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
  if (!sessionUser || sessionUser !== currentUser() || (sessionUser.userId ?? sessionUser.id) !== scope.userId) return;

  const cache = queryClient.getQueryCache();
  const matchingQueries = { queryKey: projectListScopeKey(scope) };
  const inFlight = cache.findAll({ ...matchingQueries, fetchStatus: "fetching" })
    .map(query => query.promise);
  if (inFlight.length) {
    // Let older reads settle before applying the committed reaction.
    await Promise.allSettled(inFlight);
    if (sessionUser !== currentUser()) return;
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
