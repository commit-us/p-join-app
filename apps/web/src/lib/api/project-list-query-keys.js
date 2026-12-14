export const PROJECT_LIST_QUERY_KEY = ["projects"];

export function projectListScopeKey(scope) {
  return [...PROJECT_LIST_QUERY_KEY, scope];
}

export function projectListQueryKey(scope, { q, sort, recruitmentStatus }, technologyIds) {
  return [...projectListScopeKey(scope), { q, sort, recruitmentStatus, technologyIds }];
}

export function projectListLikesKey(scope) {
  return [...projectListScopeKey(scope), { sort: "likeCount_desc" }];
}

export const ME_PARTICIPATING_PROJECTS_QUERY_KEY = ["participating-projects", "me"];

export function meParticipatingProjectsQueryKey(userId) {
  return [...ME_PARTICIPATING_PROJECTS_QUERY_KEY, userId];
}

export const ME_APPLICATIONS_QUERY_KEY = ["applications", "me"];

export function meApplicationsQueryKey(userId) {
  return [...ME_APPLICATIONS_QUERY_KEY, userId];
}
