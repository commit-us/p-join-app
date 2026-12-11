import { getProjects } from "../../../lib/api/projects.js";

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
