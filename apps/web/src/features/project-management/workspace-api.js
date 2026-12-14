import { apiRequest } from "../../lib/api/client.js";
import { authenticatedMutation } from "../../lib/auth/client.js";

const path = id => `/api/projects/${encodeURIComponent(id)}`;
export const workspaceKey = (userId, projectId) => ["project-workspace", userId, projectId];

async function read(url, signal) {
  const { data } = await apiRequest(url, { signal, cache: "no-store" });
  return data;
}

export const getWorkspace = (id, signal) => read(`${path(id)}/dashboard`, signal);
export const getWorkspaceMember = (id, userId, signal) => read(`${path(id)}/members/${encodeURIComponent(userId)}?include=latestActivity`, signal);
export const getWorkspaceActivities = (id, cursor) => read(`${path(id)}/activities?${new URLSearchParams({ cursor })}`);
export const getWorkspaceMembers = (id, page, signal) => read(`${path(id)}/members?page=${page}`, signal);
export const saveWorkspaceGoals = (id, items) => authenticatedMutation(`${path(id)}/weekly-goals`, { items }, { method: "PUT" });
