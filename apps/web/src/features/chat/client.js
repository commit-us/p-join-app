import { apiRequest, ApiClientError } from "../../lib/api/client.js";
import { getCurrentUser } from "../../lib/auth/client.js";

async function request(path, options) {
  const result = await apiRequest(path, { cache: "no-store", ...options }, { notifyOnUnauthenticated: false });
  if (!result?.data) throw new ApiClientError(0, "INVALID_RESPONSE", "채팅 응답을 확인할 수 없습니다.");
  return result.data;
}
const page = (before) => before ? `?before=${encodeURIComponent(before)}` : "";
const attachments = (chat) => messages(chat).replace(/\/messages$/, "/attachments");
function messages(chat) {
  if (typeof chat === "string" || !chat?.kind || chat.kind === "application") {
    const id = typeof chat === "string" ? chat : chat.applicationId;
    return `/api/applications/${encodeURIComponent(id)}/messages`;
  }
  return `/api/inquiry-chats/${encodeURIComponent(chat.inquiryChatId)}/messages`;
}
async function mutation(path, method, body) {
  const { csrfToken } = await request("/api/auth/csrf-token");
  if (!csrfToken) throw new ApiClientError(0, "INVALID_RESPONSE", "인증 정보를 확인해 주세요.");
  return request(path, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify(body) });
}
export const chatClient = {
  subscribe(onChange) {
    if (typeof EventSource === "undefined") return () => {};
    const source = new EventSource("/api/me/chats/events", { withCredentials: true });
    source.addEventListener("chat.changed", onChange);
    source.addEventListener("open", onChange);
    return () => source.close();
  },
  async currentUser() { return (await getCurrentUser({ notifyOnUnauthenticated: false })).data; },
  listChats: (before) => request(`/api/me/chats${page(before)}`),
  resolveApplicationChat: (id) => request(`/api/applications/${encodeURIComponent(id)}/chat`),
  leaveChat: (chat) => mutation(`${messages(chat).replace(/\/messages$/, "/chat")}/leave`, "POST"),
  pinChat: (chat, pinned) => mutation(`${messages(chat).replace(/\/messages$/, "/chat")}/pin`, "PATCH", { pinned }),
  openInquiryChat: (projectId, participantId) => mutation(`/api/projects/${encodeURIComponent(projectId)}/inquiry-chats`, "POST", { participantId }),
  listMessages: (chat, before) => request(`${messages(chat)}${page(before)}`),
  send: (chat, body) => mutation(messages(chat), "POST", body),
  read: (chat, lastReadMessageId) => mutation(`${messages(chat)}/read`, "PATCH", { lastReadMessageId }),
  unread: (projectId) => request(`/api/me/chats/unread-count${projectId ? `?${new URLSearchParams({ projectId })}` : ""}`),
  attachmentUrl: (chat, id) => `${attachments(chat)}/${encodeURIComponent(id)}`,
  pendingAttachments: (chat) => request(attachments(chat)),
  async uploadAttachment(chat, file) {
    const { csrfToken } = await request("/api/auth/csrf-token");
    const body = new FormData();
    body.append("file", file);
    return request(attachments(chat), { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body });
  },
  async removeAttachment(chat, id) {
    const { csrfToken } = await request("/api/auth/csrf-token");
    return apiRequest(`${attachments(chat)}/${encodeURIComponent(id)}`, {
      method: "DELETE", headers: { "X-CSRF-Token": csrfToken },
    }, { notifyOnUnauthenticated: false });
  },
};
