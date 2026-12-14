import { expect, test, vi } from "vitest";
import { listProjectChats, resolveSupportChat } from "./open-chat.js";

const chat = (applicationId, projectId, participantId) => ({ applicationId,
  project: { id: projectId }, participant: { id: participantId } });

test("application entry uses the authorized server resolution to continue a prior inquiry", async () => {
  const inquiry = { kind: "inquiry", inquiryChatId: "prior-inquiry" };
  const api = { resolveApplicationChat: vi.fn().mockResolvedValue(inquiry), listChats: vi.fn() };
  expect(await resolveSupportChat(api, { applicationId: "application" })).toEqual(inquiry);
  expect(api.resolveApplicationChat).toHaveBeenCalledWith("application");
  expect(api.listChats).not.toHaveBeenCalled();
});

test("resolves the actual application across pages, scoped to both project and fixed peer", async () => {
  const target = chat("application-b", "project-b", "original-owner");
  const api = { listChats: vi.fn()
    .mockResolvedValueOnce({ items: [chat("application-a", "project-a", "original-owner")], nextCursor: "next" })
    .mockResolvedValueOnce({ items: [target], nextCursor: null }) };
  expect(await resolveSupportChat(api, { applicationId: "application-b" })).toEqual(target);
  expect(api.listChats.mock.calls).toEqual([[undefined], ["next"]]);
});

test("opens a project inquiry before an application using only the requested project and participant", async () => {
  const inquiry = { kind: "inquiry", inquiryChatId: "inquiry-1", project: { id: "project" }, participant: { id: "owner" } };
  const api = { openInquiryChat: vi.fn().mockResolvedValue(inquiry), listChats: vi.fn() };
  expect(await resolveSupportChat(api, { projectId: "project", participantId: "owner" })).toEqual(inquiry);
  expect(api.openInquiryChat).toHaveBeenCalledWith("project", "owner");
  expect(api.listChats).not.toHaveBeenCalled();
  expect(await resolveSupportChat(api, { projectId: "project" })).toBeNull();
});

test("project support list includes only authorized conversations for that project across pages", async () => {
  const a = chat("a", "project", "applicant-a"), b = chat("b", "project", "applicant-b");
  const api = { listChats: vi.fn()
    .mockResolvedValueOnce({ items: [a, chat("other", "other-project", "peer")], nextCursor: "next" })
    .mockResolvedValueOnce({ items: [b], nextCursor: null }) };
  expect(await listProjectChats(api, "project")).toEqual([a, b]);
});
