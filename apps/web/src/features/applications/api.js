import { ApiClientError, apiRequest } from "../../lib/api/client.js";
import { authenticatedMutation } from "../../lib/auth/client.js";

const projectPath = projectId => `/api/projects/${encodeURIComponent(projectId)}`;
const applicationsPath = projectId => `${projectPath(projectId)}/applications`;
const applicationPath = (projectId, id) => `${applicationsPath(projectId)}/${encodeURIComponent(id)}`;

async function read(path, signal) {
  const { data } = await apiRequest(path, { signal, cache: "no-store" });
  return data;
}

export async function submitProjectApplication(projectId, comment) {
  const { data } = await authenticatedMutation(applicationsPath(projectId), { comment, privacyConsent: true });
  if (typeof data?.id !== "string" || data.status !== "pending") {
    throw new ApiClientError(201, "INVALID_RESPONSE", "지원 신청 응답을 확인할 수 없습니다. 지원 상태를 다시 확인해 주세요.");
  }
  return data;
}

export async function cancelProjectApplication(projectId, applicationId) {
  const { data } = await authenticatedMutation(
    `${applicationPath(projectId, applicationId)}/cancel`, undefined, { method: "PATCH" },
  );
  if (data?.id !== applicationId || data.status !== "cancelled") {
    throw new ApiClientError(200, "INVALID_RESPONSE", "지원 취소 결과를 확인할 수 없습니다.");
  }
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

export function getProjectOverview(projectId, signal) {
  return read(`${projectPath(projectId)}/overview`, signal);
}

export async function getMyApplications({ page, size, signal }) {
  const params = new URLSearchParams([
    ["page", String(page)],
    ["size", String(size)],
    ["status", "pending"],
    ["status", "rejected"],
    ["status", "cancelled"],
  ]);
  const data = await read(`/api/me/applications?${params}`, signal);
  if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0 ||
      data.page !== page || data.size !== size) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "지원한 프로젝트 목록 응답 형식이 올바르지 않습니다.");
  }
  return data;
}
