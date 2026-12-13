import { ApiClientError, apiRequest } from "../api/client.js";
import { API_PATHS } from "../api/paths.js";

async function csrfToken() {
  const payload = await apiRequest(API_PATHS.csrfToken, { cache: "no-store" });
  const token = payload?.data?.csrfToken;
  if (typeof token !== "string" || token.length === 0) {
    throw new ApiClientError(0, "INVALID_RESPONSE", "CSRF 토큰 응답이 올바르지 않습니다.");
  }
  return token;
}

export async function authenticatedMutation(path, body, { method = "POST" } = {}) {
  const token = await csrfToken();
  const headers = { "X-CSRF-Token": token };
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isFormData) {
    headers["Content-Type"] = "application/json";
  }
  return apiRequest(path, {
    method,
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });
}

export async function login(loginId, password) {
  const credentials = { loginId, password };
  try {
    return await authenticatedMutation(API_PATHS.login, credentials);
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.code !== "INVALID_CSRF_TOKEN") throw error;
    // The server rejects invalid CSRF tokens before checking credentials or creating a session.
    return authenticatedMutation(API_PATHS.login, credentials);
  }
}

export async function signup({ loginId, password, email, nickname }) {
  const token = await csrfToken();
  try {
    return await apiRequest(API_PATHS.signup, {
      method: "POST",
      headers: { "X-CSRF-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ loginId, password, email, nickname }),
    });
  } catch (error) {
    if (error instanceof ApiClientError && error.code === "SIGNUP_SESSION_FAILED") {
      error.accountMayExist = true;
    }
    throw error;
  }
}

export function logout() {
  return authenticatedMutation(API_PATHS.logout);
}

export function getCurrentUser({ notifyOnUnauthenticated = true, signal } = {}) {
  return apiRequest(API_PATHS.me, { cache: "no-store", signal }, { notifyOnUnauthenticated });
}

export function getProfile({ signal } = {}) {
  return apiRequest(API_PATHS.profile, { cache: "no-store", signal });
}

export function updateProfile(profile) {
  return authenticatedMutation(API_PATHS.profile, profile, { method: "PATCH" });
}

export function uploadProfileAvatar(file) {
  const body = new FormData();
  body.append("image", file);
  return authenticatedMutation(API_PATHS.profileAvatar, body);
}

export function changePassword(currentPassword, newPassword) {
  return authenticatedMutation(
    API_PATHS.profilePassword,
    { currentPassword, newPassword },
    { method: "PATCH" },
  );
}

export function getWithdrawalStatus({ signal } = {}) {
  return apiRequest("/api/auth/withdrawal", { cache: "no-store", signal });
}

export function withdrawAccount(deleteProjectIds = []) {
  return authenticatedMutation("/api/auth/withdrawal", { deleteProjectIds });
}

export function getMembershipSettings(projectId, { signal } = {}) {
  return apiRequest(`/api/projects/${encodeURIComponent(projectId)}/membership`, { cache: "no-store", signal });
}

export function updateMembership(projectId, action, targetId) {
  const projectPath = `/api/projects/${encodeURIComponent(projectId)}`;
  if (action === "leave") {
    return authenticatedMutation(`${projectPath}/members/me`, undefined, { method: "DELETE" });
  }
  return authenticatedMutation(`${projectPath}/owner`, { newOwnerId: targetId }, { method: "PUT" });
}
