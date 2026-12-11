import { apiRequest, ApiClientError } from "../../lib/api/client.js";
import { getCurrentUser } from "../../lib/auth/client.js";

async function request(path, options) {
  const result = await apiRequest(path, { cache: "no-store", ...options }, { notifyOnUnauthenticated: false });
  if (!result?.data) throw new ApiClientError(0, "INVALID_RESPONSE", "채팅 응답을 확인할 수 없습니다.");
  return result.data;
}
const page = (before) => before ? `?before=${encodeURIComponent(before)}` : "";
const messages = (id) => `/api/applications/${encodeURIComponent(id)}/messages`;
async function mutation(path, method, body) {
  const { csrfToken } = await request("/api/auth/csrf-token");
  if (!csrfToken) throw new ApiClientError(0, "INVALID_RESPONSE", "인증 정보를 확인해 주세요.");
  return request(path, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify(body) });
}
export const chatClient = {
  async currentUser() { return (await getCurrentUser({ notifyOnUnauthenticated: false })).data; },
  listChats: (before) => request(`/api/me/chats${page(before)}`),
  listMessages: (id, before) => request(`${messages(id)}${page(before)}`),
  send: (id, body) => mutation(messages(id), "POST", body),
  read: (id, lastReadMessageId) => mutation(`${messages(id)}/read`, "PATCH", { lastReadMessageId }),
  unread: () => request("/api/me/chats/unread-count"),
};
