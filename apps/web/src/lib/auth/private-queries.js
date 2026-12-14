import { ME_BOOKMARKS_QUERY_KEY, meBookmarksQueryKey } from "../api/bookmark-cache.js";
import { projectMyStateScopeKey } from "../api/projects.js";
import {
  ME_APPLICATIONS_QUERY_KEY,
  ME_PARTICIPATING_PROJECTS_QUERY_KEY,
  meApplicationsQueryKey,
  meParticipatingProjectsQueryKey,
  projectListScopeKey,
} from "../api/project-list-query-keys.js";
import { CURRENT_PROFILE_QUERY_KEY, currentProfileQueryKey } from "../profile/queries.js";

export async function clearPrivateQueries(queryClient, userId) {
  const profile = userId
    ? { queryKey: currentProfileQueryKey(userId), exact: true }
    : { queryKey: CURRENT_PROFILE_QUERY_KEY };
  const scope = userId ? { status: "authenticated", userId } : { status: "authenticated" };
  const filters = [
    profile,
    userId
      ? { queryKey: meBookmarksQueryKey(userId), exact: true }
      : { queryKey: ME_BOOKMARKS_QUERY_KEY },
    userId
      ? { queryKey: meParticipatingProjectsQueryKey(userId), exact: true }
      : { queryKey: ME_PARTICIPATING_PROJECTS_QUERY_KEY },
    userId
      ? { queryKey: meApplicationsQueryKey(userId), exact: true }
      : { queryKey: ME_APPLICATIONS_QUERY_KEY },
    { queryKey: projectMyStateScopeKey(userId) },
    { queryKey: projectListScopeKey(scope) },
    // A failed session check can still leave credentials on list requests.
    { queryKey: projectListScopeKey({ status: "unavailable" }) },
  ];

  await Promise.all(filters.map(filter => queryClient.cancelQueries(filter)));
  filters.forEach(filter => queryClient.removeQueries(filter));
}
