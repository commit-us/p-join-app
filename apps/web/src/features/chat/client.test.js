import { afterEach, expect, test, vi } from "vitest";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("../../lib/api/client.js", () => ({ apiRequest, ApiClientError: class extends Error {} }));
vi.mock("../../lib/auth/client.js", () => ({ getCurrentUser: vi.fn() }));
import { chatClient } from "./client.js";

afterEach(() => vi.resetAllMocks());
test("project unread count uses one scoped request without loading conversation pages", async () => {
  apiRequest.mockResolvedValue({ data: { unreadCount: 2 } });
  expect(await chatClient.unread("project-id")).toEqual({ unreadCount: 2 });
  expect(apiRequest).toHaveBeenCalledTimes(1);
  expect(apiRequest.mock.calls[0][0]).toBe("/api/me/chats/unread-count?projectId=project-id");
});
test("application resolution and personal lifecycle mutations use the authenticated chat endpoints and CSRF", async () => {
  apiRequest.mockImplementation(async (path) => ({ data: path === "/api/auth/csrf-token" ? { csrfToken: "test-csrf" } : {} }));
  await chatClient.resolveApplicationChat("application");
  await chatClient.leaveChat({ kind: "inquiry", inquiryChatId: "inquiry" });
  await chatClient.pinChat({ kind: "application", applicationId: "application" }, true);
  expect(apiRequest.mock.calls.map(([path]) => path)).toEqual([
    "/api/applications/application/chat", "/api/auth/csrf-token", "/api/inquiry-chats/inquiry/chat/leave",
    "/api/auth/csrf-token", "/api/applications/application/chat/pin",
  ]);
  expect(apiRequest.mock.calls[2][1]).toEqual(expect.objectContaining({ method: "POST",
    headers: expect.objectContaining({ "X-CSRF-Token": "test-csrf" }) }));
  expect(apiRequest.mock.calls[4][1]).toEqual(expect.objectContaining({ method: "PATCH", body: '{"pinned":true}',
    headers: expect.objectContaining({ "X-CSRF-Token": "test-csrf" }) }));
});
