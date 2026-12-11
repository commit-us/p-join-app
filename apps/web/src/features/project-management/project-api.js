import { ApiClientError, apiRequest } from "../../lib/api/client";
import { API_PATHS } from "../../lib/api/paths";

const PROJECTS = "/api/projects";

export const MY_PROJECTS_PATH = "/admin/project";
export const NEW_PROJECT_PATH = "/new-project";

export function myProjectPath(projectId) {
  return `${MY_PROJECTS_PATH}?projectId=${encodeURIComponent(projectId)}`;
}

export function projectSettingsPath(projectId) {
  return `/admin/setting/${encodeURIComponent(projectId)}`;
}

export function applicantsPath(projectId) {
  return `/admin/applicants/${encodeURIComponent(projectId)}`;
}

export function participatingProjectsQuery(userId, { includeOwned = false } = {}) {
  return {
    queryKey: ["participating-projects", userId, includeOwned],
    initialPageParam: null,
    staleTime: 0,
    queryFn: async ({ pageParam, signal }) => {
      const query = new URLSearchParams({ limit: "6" });
      if (pageParam) query.set("cursor", pageParam);
      if (includeOwned) query.set("includeOwned", "true");
      const { data } = await apiRequest(`/api/me/projects?${query}`, { cache: "no-store", signal });
      return data;
    },
    getNextPageParam: ({ nextCursor }) => nextCursor ?? undefined,
  };
}

export async function getProjectOverview(projectId, signal) {
  const { data } = await apiRequest(`${PROJECTS}/${encodeURIComponent(projectId)}/overview`, {
    cache: "no-store",
    signal,
  });
  return data;
}

export async function getOwnedProjects(page, signal, projectId) {
  const query = new URLSearchParams({ page: String(page), size: projectId ? "1" : "100" });
  if (projectId) query.set("projectId", projectId);
  const { data } = await apiRequest(`${PROJECTS}/me?${query}`, { cache: "no-store", signal });
  return data;
}

export async function getOwnedProject(projectId, signal) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) {
    throw new ApiClientError(400, "INVALID_PROJECT_ID", "프로젝트 ID 형식이 올바르지 않습니다.");
  }
  const { items } = await getOwnedProjects(1, signal, projectId);
  if (items[0]) return items[0];

  await getProject(projectId, signal);
  throw new ApiClientError(403, "FORBIDDEN", "프로젝트를 관리할 권한이 없습니다.");
}

export async function getProject(projectId, signal) {
  const { data } = await apiRequest(`${PROJECTS}/${encodeURIComponent(projectId)}`, { signal });
  return data;
}

export async function getProjectMembers(projectId, page, signal) {
  const { data } = await apiRequest(`${PROJECTS}/${encodeURIComponent(projectId)}/members?page=${page}`, {
    cache: "no-store",
    signal,
  });
  return data;
}

export async function searchTechStacks(keyword, signal) {
  const { data } = await apiRequest(`/api/tech-stacks?search=${encodeURIComponent(keyword)}`, { signal });
  return data.items;
}

async function getProjectCsrfToken() {
  const { data } = await apiRequest(API_PATHS.csrfToken, { cache: "no-store" });
  if (typeof data?.csrfToken !== "string" || !data.csrfToken) {
    throw new ApiClientError(0, "INVALID_RESPONSE", "CSRF 토큰 응답이 올바르지 않습니다.");
  }
  return data.csrfToken;
}

export async function saveProject(projectId, values) {
  const csrfToken = await getProjectCsrfToken();
  const response = await apiRequest(projectId ? `${PROJECTS}/${encodeURIComponent(projectId)}` : PROJECTS, {
    method: projectId ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(values),
  });
  return response.data;
}


export async function deleteProject(projectId) {
  const csrfToken = await getProjectCsrfToken();
  await apiRequest(`${PROJECTS}/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    headers: { "X-CSRF-Token": csrfToken },
  });
}
