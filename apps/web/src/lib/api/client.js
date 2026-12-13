import { notifySessionExpired } from "../auth/navigation.js";

export class ApiClientError extends Error {
  constructor(status, code, message, field, requestId) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.field = field;
    this.requestId = requestId;
  }
}

export async function apiRequest(path, options = {}, { notifyOnUnauthenticated = true } = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: "include",
      headers: {
        Accept: "application/json",
        "ngrok-skip-browser-warning": "true",
        ...options.headers,
      },
    });
  } catch {
    throw new ApiClientError(0, "NETWORK_ERROR", "서버에 연결할 수 없습니다.");
  }

  if (response.ok) {
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw new ApiClientError(response.status, "INVALID_RESPONSE", "서버 응답 형식이 올바르지 않습니다.");
    }
  }

  const payload = await response.json().catch(() => null);
  const code = payload?.error?.code ?? "UNKNOWN_ERROR";
  const message = payload?.error?.message ?? "요청을 처리하지 못했습니다.";
  if (notifyOnUnauthenticated && code === "UNAUTHENTICATED") notifySessionExpired();
  const field = typeof payload?.error?.field === "string" ? payload.error.field : undefined;
  const requestId = typeof payload?.error?.requestId === "string"
    ? payload.error.requestId
    : undefined;
  throw new ApiClientError(response.status, code, message, field, requestId);
}
