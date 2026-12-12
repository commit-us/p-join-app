import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createChatService } from "./service.js";
import { createChatRouter } from "./router.js";
import { createMemoryRepository } from "./test-support/memory-repository.js";
import { corsAndOrigin } from "../../auth/origin.js";
import { createCsrfProtection } from "../../auth/csrf.js";
import { errorHandler } from "../../middleware/error-handler.js";
import { httpRequest } from "../applications/test-support/http.js";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const a = id(1), b = id(2), other = id(3), projectId = id(4), applicationId = id(5), inquiryChatId = id(6);
const at = "2026-12-12T00:00:00.000Z";
function setup() {
  const repository = createMemoryRepository({
    users: [a, b, other].map((userId) => ({ id: userId, nickname: "Synthetic", status: "ACTIVE" })),
    projects: [{ id: projectId, ownerId: other, title: "Test", lifecycleStatus: "active" }],
    projectMembers: [{ projectId, userId: a }, { projectId, userId: b }],
    conversations: [{ id: applicationId, applicantId: a, ownerParticipantId: b, projectId,
      projectTitle: "Test", applicationStatus: "approved", projectStatus: "active", createdAt: at }],
    inquiryChats: [{ id: inquiryChatId, projectId, requesterId: a, participantId: b, createdAt: at }],
  });
  return { repository, service: createChatService(repository) };
}

test("member entry continues the prior inquiry in either direction without exposing it to the new owner", async () => {
  const { service, repository } = setup();
  const msg = await service.sendInquiryMessage(a, inquiryChatId, { clientMessageId: id(20), body: "before applying" });
  for (const actor of [a, b]) {
    assert.equal((await service.resolveApplicationChat(actor, applicationId)).inquiryChatId, inquiryChatId);
  }
  assert.equal((await service.openProjectInquiryChat(b, projectId, a)).inquiryChatId, inquiryChatId);
  assert.equal((await service.listInquiryMessages(b, inquiryChatId)).items[0].id, msg.message.id);
  assert.equal(repository.snapshot().inquiryChats.length, 1);
  assert.equal((await service.listChats(a)).items.length, 1, "an empty support conversation does not duplicate the existing inquiry");
  await assert.rejects(service.resolveApplicationChat(other, applicationId), { code: "FORBIDDEN" });
  const seed = repository.snapshot(); seed.inquiryChats = []; seed.inquiryMessages = [];
  assert.equal((await createChatService(createMemoryRepository(seed)).resolveApplicationChat(a, applicationId)).applicationId, applicationId);
  assert.equal((await createChatService(createMemoryRepository(seed)).openProjectInquiryChat(a, projectId, b)).applicationId, applicationId);
});

for (const kind of ["application", "inquiry"]) {
  const scope = kind === "application" ? { applicationId } : { inquiryChatId };
  const conversationId = Object.values(scope)[0];
  test(`${kind}: leaving closes writes, hides only the leaver, preserves peer history and cannot reopen`, async () => {
    const { service, repository } = setup();
    const send = (actor, n) => kind === "application"
      ? service.sendMessage(actor, conversationId, { clientMessageId: id(n), body: "fixture" })
      : service.sendInquiryMessage(actor, conversationId, { clientMessageId: id(n), body: "fixture" });
    const list = (actor) => kind === "application" ? service.listMessages(actor, conversationId) : service.listInquiryMessages(actor, conversationId);
    await send(b, 20);
    await assert.rejects(service.leaveChat(other, scope), { code: "FORBIDDEN" });
    await assert.rejects(service.pinChat(other, scope, { pinned: true }), { code: "FORBIDDEN" });
    await service.pinChat(a, scope, { pinned: true });
    await Promise.all([service.leaveChat(a, scope), service.leaveChat(a, scope)]);
    assert.equal((await service.listChats(a)).items.some((c) => c[Object.keys(scope)[0]] === conversationId), false);
    assert.equal((await service.unreadCount(a)).unreadCount, 0);
    await assert.rejects(list(a), { code: "CHAT_LEFT" });
    await assert.rejects(service.pinChat(a, scope, { pinned: true }), { code: "CHAT_LEFT" });
    const history = await list(b);
    assert.equal(history.items.length, 1); assert.equal(history.closedById, a); assert.ok(history.closedAt);
    await assert.rejects(send(b, 21), { code: "CHAT_READ_ONLY" });
    await assert.rejects(service.authorizeAttachment(b, scope), { code: "CHAT_READ_ONLY" });
    if (kind === "inquiry") await assert.rejects(service.openProjectInquiryChat(a, projectId, b), { code: "CHAT_LEFT" });
    await service.leaveChat(b, scope);
    assert.equal((await service.listChats(b)).items.some((c) => c[Object.keys(scope)[0]] === conversationId), false);
    assert.equal(repository.snapshot().lifecycles[0].closedById, a, "the first closer is immutable");
    assert.equal(repository.snapshot()[kind === "inquiry" ? "inquiryMessages" : "messages"].length, 1);
  });
}

test("pins are personal and keyset pagination crosses pinned and unpinned chat kinds", async () => {
  const { service } = setup();
  // Preserve both legacy histories if messages already exist in both scopes.
  await service.sendMessage(a, applicationId, { clientMessageId: id(21), body: "legacy support history" });
  await service.pinChat(a, { applicationId }, { pinned: true });
  const first = await service.listChats(a, { limit: 1 });
  assert.equal(first.items[0].applicationId, applicationId);
  const second = await service.listChats(a, { limit: 1, before: first.nextCursor });
  assert.equal(second.items[0].inquiryChatId, inquiryChatId); assert.equal(second.nextCursor, null);
  assert.equal((await service.listChats(b)).items.every((c) => !c.pinnedAt), true);
  await service.pinChat(a, { applicationId }, { pinned: false });
  assert.equal((await service.listChats(a)).items[0].inquiryChatId, inquiryChatId);
  await assert.rejects(service.pinChat(a, { applicationId }, { pinned: "true" }), { code: "INVALID_INPUT" });
});

test("lifecycle HTTP routes enforce session, Origin, CSRF, fixed participants and peer read-only history", async () => {
  const { service } = setup();
  const app = express(), csrf = createCsrfProtection({});
  const context = [corsAndOrigin, (req, _res, next) => {
    if (req.get("x-test-user")) req.auth = { userId: req.get("x-test-user"), sessionId: `session-${req.get("x-test-user")}` };
    next();
  }];
  app.get("/csrf", context, (req, res) => res.json({ token: csrf.getCsrfToken(req, res) }));
  app.use("/api", createChatRouter({ service, context, requireCsrf: csrf.requireCsrf, afterMutation: async () => {} }));
  app.use(errorHandler);
  const token = (await httpRequest(app, { path: "/csrf", headers: { "x-test-user": a } })).body.token;
  const headers = { "x-test-user": a, origin: "http://localhost:3000", cookie: `pjoin_csrf=${token}`, "x-csrf-token": token };
  const path = `/api/inquiry-chats/${inquiryChatId}/chat`;
  assert.equal((await httpRequest(app, { method: "POST", path: `${path}/leave`, headers: { origin: "http://localhost:3000" } })).status, 401);
  assert.equal((await httpRequest(app, { method: "POST", path: `${path}/leave`, headers: { "x-test-user": a } })).status, 403);
  assert.equal((await httpRequest(app, { method: "POST", path: `${path}/leave`, headers: { ...headers, origin: "https://untrusted.invalid" } })).status, 403);
  assert.equal((await httpRequest(app, { path: `/api/applications/${applicationId}/chat`, headers: { "x-test-user": b } })).body.data.inquiryChatId, inquiryChatId);
  assert.equal((await httpRequest(app, { method: "PATCH", path: `${path}/pin`, headers, body: { pinned: true } })).status, 200);
  assert.equal((await httpRequest(app, { method: "POST", path: `${path}/leave`, headers })).status, 200);
  assert.equal((await httpRequest(app, { path: `/api/inquiry-chats/${inquiryChatId}/messages`, headers: { "x-test-user": a } })).status, 410);
  const history = await httpRequest(app, { path: `/api/inquiry-chats/${inquiryChatId}/messages`, headers: { "x-test-user": b } });
  assert.equal(history.status, 200); assert.equal(history.body.data.closedById, a);
});
