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

async function authenticatedMutation(path, body, { method = "POST" } = {}) {
  const token = await csrfToken();
  const headers = { "X-CSRF-Token": token };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return apiRequest(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function login(loginId, password) {
  return authenticatedMutation(API_PATHS.login, { loginId, password });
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

export function getCurrentUser({ notifyOnUnauthenticated = true } = {}) {
  return apiRequest(API_PATHS.me, { cache: "no-store" }, { notifyOnUnauthenticated });
}
