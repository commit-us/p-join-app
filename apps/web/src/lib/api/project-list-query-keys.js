export function projectListScopeKey(scope) {
  return ["projects", scope];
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
