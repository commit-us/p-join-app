import { ApiClientError, apiRequest } from "./client.js";
import { API_PATHS } from "./paths.js";
import { authenticatedMutation } from "../auth/client.js";

export async function getProjects({ q, technologyIds, sort = "createdAt_desc", recruitmentStatus, cursor, signal }) {
  const params = new URLSearchParams({ sort, limit: "6" });
  if (q) params.set("q", q);
  if (recruitmentStatus === "open" || recruitmentStatus === "closed") {
    params.set("recruitmentStatus", recruitmentStatus);
  }
  if (cursor) params.set("cursor", cursor);
  if (technologyIds.length) params.set("techStackIds", technologyIds.join(","));
  const payload = await apiRequest(`${API_PATHS.projects}?${params}`, { signal, cache: "no-store" });
  if (!Array.isArray(payload?.data?.items)) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "프로젝트 목록 응답을 확인해 주세요.");
  }
  return { items: payload.data.items, nextCursor: payload.data.nextCursor ?? null };
}

export async function getProjectTechnologies(signal) {
  const payload = await apiRequest(API_PATHS.techStacks, { signal });
  if (!Array.isArray(payload?.data?.items)) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "기술 스택 응답을 확인해 주세요.");
  }
  return payload.data.items;
}

export function projectMyStateScopeKey(userId) {
  return userId ? ["project-my-state", userId] : ["project-my-state"];
}

export function projectMyStateQueryKey(userId, projectId) {
  return [...projectMyStateScopeKey(userId), projectId];
}

export function projectLikeCountQueryKey(projectId) {
  return ["project-like-count", projectId];
}

export async function getProjectMyState(projectId, signal) {
  const payload = await apiRequest(`${API_PATHS.projects}/${encodeURIComponent(projectId)}/me`, {
    signal, cache: "no-store",
  });
  const data = payload?.data;
  const application = data?.myApplication;
  if (typeof data?.isLiked !== "boolean" || typeof data?.isBookmarked !== "boolean" ||
      (application !== null && (typeof application?.applicationId !== "string" ||
        !["pending", "approved", "rejected", "cancelled"].includes(application.status)))) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "프로젝트 내 상태 응답을 확인해 주세요.");
  }
  return data;
}

export async function updateProjectReaction({ id, reaction, active }) {
  const payload = await authenticatedMutation(`${API_PATHS.projects}/${encodeURIComponent(id)}/${reaction}`, undefined, {
    method: active ? "PUT" : "DELETE",
  });
  return payload.data;
}
