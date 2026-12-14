import { apiRequest } from "../../lib/api/client.js";
import { authenticatedMutation } from "../../lib/auth/client.js";

const projectPath = projectId => `/api/projects/${encodeURIComponent(projectId)}`;
const applicationsPath = projectId => `${projectPath(projectId)}/applications`;
const applicationPath = (projectId, id) => `${applicationsPath(projectId)}/${encodeURIComponent(id)}`;

async function read(path, signal) {
  const { data } = await apiRequest(path, { signal, cache: "no-store" });
  return data;
}

export const projectApplicantsKey = (userId, projectId) => ["project-applicants", userId, projectId];

export const decideApplication = (projectId, id, status) => authenticatedMutation(`${applicationPath(projectId, id)}/decision`, { status }, { method: "PATCH" });
export const bulkRejectApplications = (projectId, applicationIds) => authenticatedMutation(`${applicationsPath(projectId)}/bulk-reject`, { applicationIds });
export const getPendingApplicationIds = projectId => read(`${applicationsPath(projectId)}/pending-ids`);
export const removeProjectMember = (projectId, userId) => authenticatedMutation(`${projectPath(projectId)}/members/${encodeURIComponent(userId)}`, undefined, { method: "DELETE" });

export function getProjectApplicants(projectId, filters, signal) {
  return read(`${applicationsPath(projectId)}?${new URLSearchParams(filters)}`, signal);
}
