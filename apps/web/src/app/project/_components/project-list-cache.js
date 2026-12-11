import { getProjects, projectLikeCountQueryKey, projectMyStateQueryKey } from "../../../lib/api/projects.js";
import { AUTH_SESSION_QUERY_KEY } from "../../../lib/auth/queries.js";

export const PROJECT_LIST_STALE_TIME_MS = 30_000;

export async function fetchProjectListPage(options) {
  const page = await getProjects(options);
  return options.cursor === null ? { ...page, receivedAt: Date.now() } : page;
}

export function prepareProjectListFirstPage(queryClient, queryKey) {
  const filters = { queryKey, exact: true };
  const state = queryClient.getQueryState(queryKey);
  if (!state) return;

  const firstPage = state.data?.pages[0];
  if (state.isInvalidated || !Number.isFinite(firstPage?.receivedAt) ||
      Date.now() - firstPage.receivedAt >= PROJECT_LIST_STALE_TIME_MS) {
    void queryClient.resetQueries(filters);
    return;
  }

  // Stop in-flight pagination before retaining only the first page.
  void queryClient.cancelQueries(filters);
  queryClient.setQueryData(queryKey, { pages: [firstPage], pageParams: [null] }, {
    updatedAt: firstPage.receivedAt,
  });
}

export async function updateProjectDetailReactionCache(queryClient, { id, reaction, scope }, result, sessionUser) {
  const currentUser = () => queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;
  if (!sessionUser || sessionUser !== currentUser() || (sessionUser.userId ?? sessionUser.id) !== scope.userId) return;

  if (reaction === "like") queryClient.setQueryData(projectLikeCountQueryKey(id), result.likeCount);

  const queryKey = projectMyStateQueryKey(scope.userId, id);
  const filters = { queryKey, exact: true };
  const query = queryClient.getQueryCache().find(filters);
  if (!query) return;

  // Prevent a detail request started before the save from restoring the previous selection.
  await queryClient.cancelQueries(filters);
  if (sessionUser !== currentUser()) return;

  if (!query.state.data) {
    await queryClient.invalidateQueries(filters);
    return;
  }

  const changes = reaction === "like" ? { isLiked: result.isLiked } : { isBookmarked: result.isBookmarked };
  query.setState({ data: { ...query.state.data, ...changes } });
}
