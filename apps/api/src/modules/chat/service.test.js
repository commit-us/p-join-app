import test from "node:test";
import assert from "node:assert/strict";
import { createChatService } from "./service.js";
import { createMemoryRepository } from "./test-support/memory-repository.js";

const key = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const applicant = key(1), owner = key(2), outsider = key(3), app = key(4), otherApp = key(5);
function fixture(status = "pending", projectStatus = "active", beforeApplying = false) {
  const repository = createMemoryRepository({
    users: [applicant, owner, outsider].map((id) => ({ id, nickname: id, status: "ACTIVE", email: "private" })),
    projects: [{ id: key(6), title: "PJOIN", ownerId: owner, lifecycleStatus: projectStatus }],
    conversations: (beforeApplying ? [] : [app, otherApp]).map((id) => ({ id, applicantId: applicant, ownerParticipantId: owner,
      projectId: key(6), projectTitle: "PJOIN", applicationStatus: status, projectStatus,
      createdAt: "2026-12-07T00:00:00.000Z" })),
  });
  let counter = 100;
  return { repository, service: createChatService(repository, {
    now: () => new Date("2026-12-07T00:00:00.000Z"), newId: () => key(counter++),
  }) };
}
const input = (n, body = "hello") => ({ clientMessageId: key(n), body });
const error = (code) => (e) => e.code === code;

test("project unread totals include only the actor's messages in the requested project", async () => {
  const { service } = fixture();
  await service.sendMessage(applicant, app, input(20));
  const inquiry = await service.openProjectInquiryChat(outsider, key(6), owner);
  await service.sendInquiryMessage(outsider, inquiry.inquiryChatId, input(21));
  assert.equal((await service.unreadCount(owner, { projectId: key(6) })).unreadCount, 2);
  assert.equal((await service.unreadCount(owner, { projectId: key(99) })).unreadCount, 0);
  assert.equal((await service.unreadCount(applicant, { projectId: key(6) })).unreadCount, 0);
  assert.equal((await service.unreadCount(owner)).unreadCount, 2);
  await assert.rejects(service.unreadCount(owner, { projectId: "invalid" }), error("INVALID_INPUT"));
});

for (const kind of ["application", "inquiry"]) test(`${kind}: incoming read flags use my pointer and outgoing receipts use the peer's pointer`, async () => {
  const { service } = fixture("pending", "active", kind === "inquiry");
  const target = kind === "inquiry" ? (await service.openProjectInquiryChat(applicant, key(6), owner)).inquiryChatId : app;
  const send = (actor, n) => kind === "inquiry" ? service.sendInquiryMessage(actor, target, input(n)) : service.sendMessage(actor, target, input(n));
  const list = (actor) => kind === "inquiry" ? service.listInquiryMessages(actor, target) : service.listMessages(actor, target);
  const read = (actor, lastReadMessageId) => kind === "inquiry"
    ? service.markInquiryRead(actor, target, { lastReadMessageId }) : service.markRead(actor, target, { lastReadMessageId });
  const first = (await send(owner, 20)).message;
  await send(owner, 21);
  await read(owner, first.id);
  assert.deepEqual((await list(applicant)).items.map((m) => m.readByMe), [false, false]);
  assert.deepEqual((await list(owner)).items.map((m) => m.deliveryState), ["sent", "sent"]);
  await read(applicant, first.id);
  assert.deepEqual((await list(applicant)).items.map((m) => m.readByMe), [true, false]);
  assert.deepEqual((await list(owner)).items.map((m) => m.deliveryState), ["read", "sent"]);
  assert.equal((await service.unreadCount(applicant)).unreadCount, 1);
});

test("a sender's own read position cannot mark their message read by the peer", async () => {
  const { service } = fixture();
  const { message } = await service.sendMessage(applicant, app, input(20));
  await service.markRead(applicant, app, { lastReadMessageId: message.id });
  assert.equal((await service.listMessages(applicant, app)).items[0].deliveryState, "sent");
  await service.markRead(owner, app, { lastReadMessageId: message.id });
  assert.equal((await service.listMessages(applicant, app)).items[0].deliveryState, "read");
});

test("receiver sees inquiry history, and only their read position marks outgoing messages read", async () => {
  const { service } = fixture("pending", "active", true);
  const inquiry = await service.openProjectInquiryChat(applicant, key(6), owner);
  const first = (await service.sendInquiryMessage(applicant, inquiry.inquiryChatId, input(20))).message;
  const second = (await service.sendInquiryMessage(applicant, inquiry.inquiryChatId, input(21))).message;
  assert.equal((await service.listInquiryMessages(owner, inquiry.inquiryChatId)).items.length, 2);
  await service.markInquiryRead(owner, inquiry.inquiryChatId, { lastReadMessageId: first.id });
  const page = await service.listInquiryMessages(applicant, inquiry.inquiryChatId);
  assert.deepEqual(page.items.map((m) => m.deliveryState), ["read", "sent"]);
  await service.markInquiryRead(owner, inquiry.inquiryChatId, { lastReadMessageId: second.id });
  assert.equal((await service.listInquiryMessages(applicant, inquiry.inquiryChatId)).items[1].deliveryState, "read");
});

test("attachments are private before sending, bind atomically to a message, and participate in retry identity", async () => {
  const { service, repository } = fixture();
  const scope = { applicationId: app };
  const file = await service.saveAttachment(applicant, scope, { originalName: "code.js", mediaType: "text/plain", sizeBytes: 12, storageKey: key(50) });
  await assert.rejects(service.getAttachment(owner, scope, file.id), error("NOT_FOUND"));
  await assert.rejects(service.getAttachment(outsider, scope, file.id), error("FORBIDDEN"));
  assert.equal((await service.pendingAttachments(applicant, scope)).items.length, 1);
  await assert.rejects(service.sendMessage(applicant, otherApp, { ...input(20), attachmentIds: [file.id] }), error("INVALID_INPUT"));
  const payload = { ...input(21, ""), attachmentIds: [file.id] };
  const sent = await service.sendMessage(applicant, app, payload);
  assert.equal(sent.message.attachments[0].name, "code.js");
  assert.equal(Object.hasOwn(sent.message.attachments[0], "storageKey"), false);
  assert.equal((await service.sendMessage(applicant, app, payload)).created, false);
  await assert.rejects(service.sendMessage(applicant, app, { ...payload, attachmentIds: [] }), error("INVALID_INPUT"));
  await assert.rejects(service.sendMessage(applicant, app, { ...payload, body: "첨부파일", attachmentIds: [] }), error("IDEMPOTENCY_CONFLICT"));
  assert.equal((await service.getAttachment(owner, scope, file.id)).storageKey, key(50));
  await assert.rejects(service.removeAttachment(applicant, scope, file.id), error("ATTACHMENT_ALREADY_SENT"));
  assert.equal((await service.listMessages(owner, app)).items[0].attachments[0].id, file.id);
  assert.equal(repository.snapshot().messages.length, 1);
});

test("inquiry attachment limits, cancellation, and read-only checks are enforced server-side", async () => {
  const { service } = fixture("pending", "active", true);
  const inquiry = await service.openProjectInquiryChat(applicant, key(6), owner);
  const scope = { inquiryChatId: inquiry.inquiryChatId };
  const files = [];
  for (let index = 0; index < 5; index++) files.push(await service.saveAttachment(applicant, scope,
    { originalName: `${index}.txt`, mediaType: "text/plain", sizeBytes: 1, storageKey: key(50 + index) }));
  await assert.rejects(service.saveAttachment(applicant, scope, {}), error("ATTACHMENT_LIMIT"));
  await service.removeAttachment(applicant, scope, files[0].id);
  assert.equal((await service.pendingAttachments(applicant, scope)).items.length, 4);
  const sent = await service.sendInquiryMessage(applicant, inquiry.inquiryChatId, { ...input(20), attachmentIds: [files[1].id] });
  assert.equal((await service.listInquiryMessages(owner, inquiry.inquiryChatId)).items[0].attachments[0].id, files[1].id);
  assert.equal((await service.sendInquiryMessage(applicant, inquiry.inquiryChatId, { ...input(20), attachmentIds: [files[1].id] })).message.id, sent.message.id);
  const closed = fixture("rejected");
  await assert.rejects(closed.service.authorizeAttachment(applicant, { applicationId: app }), error("CHAT_READ_ONLY"));
});

test("participants only, authenticated identity, and no sender spoofing", async () => {
  const { service } = fixture();
  await assert.rejects(service.listMessages(null, app), error("UNAUTHENTICATED"));
  await assert.rejects(service.listMessages(outsider, app), error("FORBIDDEN"));
  await assert.rejects(service.sendMessage(outsider, app, input(10)), error("FORBIDDEN"));
  await assert.rejects(service.markRead(outsider, app, { lastReadMessageId: key(10) }), error("FORBIDDEN"));
  await assert.rejects(service.sendMessage(applicant, app, { ...input(10), senderId: owner }), error("INVALID_INPUT"));
  await assert.rejects(service.listMessages(owner, key(999)), error("APPLICATION_NOT_FOUND"));
  assert.equal((await service.listChats(outsider)).items.length, 0);
  assert.equal((await service.unreadCount(outsider)).unreadCount, 0);
});

test("project inquiry starts before an application, is idempotent, and keeps participant access scoped", async () => {
  const { service, repository } = fixture("pending", "active", true);
  const opened = await service.openProjectInquiryChat(applicant, key(6), owner);
  assert.equal(opened.kind, "inquiry");
  assert.equal(opened.project.id, key(6));
  assert.equal(opened.participant.id, owner);
  assert.equal(repository.snapshot().conversations.length, 0, "opening an inquiry must not create an application");
  const repeated = await service.openProjectInquiryChat(applicant, key(6), owner);
  assert.equal(repeated.inquiryChatId, opened.inquiryChatId);
  assert.equal(repository.snapshot().inquiryChats.length, 1);
  await assert.rejects(service.openProjectInquiryChat(outsider, key(6), key(999)), error("FORBIDDEN"));
  await assert.rejects(service.openProjectInquiryChat(owner, key(6), owner), error("INVALID_INPUT"));
});

test("project inquiry messages support idempotent sends, paging and read pointers", async () => {
  const { service } = fixture("pending", "active", true);
  const opened = await service.openProjectInquiryChat(applicant, key(6), owner);
  const first = await service.sendInquiryMessage(applicant, opened.inquiryChatId, input(10, "지원 전 문의"));
  assert.equal(first.created, true);
  assert.equal(first.message.conversationType, "inquiry");
  assert.equal((await service.sendInquiryMessage(applicant, opened.inquiryChatId, input(10, "지원 전 문의"))).created, false);
  assert.equal((await service.unreadCount(owner)).unreadCount, 1);
  const page = await service.listInquiryMessages(owner, opened.inquiryChatId);
  assert.equal(page.items[0].body, "지원 전 문의");
  const read = await service.markInquiryRead(owner, opened.inquiryChatId, { lastReadMessageId: page.items[0].id });
  assert.equal(read.unreadCount, 0);
  await assert.rejects(service.listInquiryMessages(outsider, opened.inquiryChatId), error("FORBIDDEN"));
  assert.equal((await service.listChats(owner)).items[0].kind, "inquiry");
});

test("new project inquiries are rejected after the project closes", async () => {
  const { service } = fixture("pending", "completed", true);
  await assert.rejects(service.openProjectInquiryChat(applicant, key(6), owner), error("CHAT_READ_ONLY"));
});

test("status matrix: only pending/approved with active project permits new messages", async () => {
  for (const status of ["pending", "approved", "rejected", "cancelled"]) {
    for (const project of ["active", "completed", "stopped"]) {
      const { service } = fixture(status, project);
      await service.listMessages(owner, app);
      if (["pending", "approved"].includes(status) && project === "active") {
        assert.equal((await service.sendMessage(owner, app, input(10))).created, true);
      } else await assert.rejects(service.sendMessage(owner, app, input(10)), error("CHAT_READ_ONLY"));
    }
  }
});

test("concurrent retries create one message and event; changed body conflicts", async () => {
  const { service, repository } = fixture();
  const results = await Promise.all(Array.from({ length: 5 }, () => service.sendMessage(applicant, app, input(10))));
  assert.equal(results.filter((r) => r.created).length, 1);
  assert.equal(repository.snapshot().messages.length, 1);
  assert.equal(repository.snapshot().events.length, 1);
  assert.equal(Object.hasOwn(repository.snapshot().events[0], "body"), false);
  await assert.rejects(service.sendMessage(applicant, app, input(10, "different")), error("IDEMPOTENCY_CONFLICT"));
  assert.equal((await service.sendMessage(owner, app, input(10))).created, true);
});

test("cursor pages are scoped, oldest first within page, without duplicates", async () => {
  const { service } = fixture();
  const ids = [];
  for (let n = 10; n < 15; n++) ids.push((await service.sendMessage(applicant, app, input(n))).message.id);
  const first = await service.listMessages(owner, app, { limit: "2" });
  assert.deepEqual(first.items.map((m) => m.id), ids.slice(3));
  const second = await service.listMessages(owner, app, { limit: 2, before: first.nextCursor });
  assert.deepEqual(second.items.map((m) => m.id), ids.slice(1, 3));
  const third = await service.listMessages(owner, app, { limit: 2, before: second.nextCursor });
  assert.deepEqual(third.items.map((m) => m.id), ids.slice(0, 1));
  assert.equal(third.nextCursor, null);
  await assert.rejects(service.listMessages(owner, otherApp, { before: first.nextCursor }), error("INVALID_CURSOR"));
  await assert.rejects(service.listMessages(owner, app, { before: "broken" }), error("INVALID_CURSOR"));
  const chats = await service.listChats(owner, { limit: 1 });
  assert.equal((await service.listChats(owner, { limit: 1, before: chats.nextCursor })).items.length, 1);
});

test("read position cannot regress or reference another conversation; own sends do not count", async () => {
  const { service } = fixture();
  const first = (await service.sendMessage(applicant, app, input(10))).message;
  const last = (await service.sendMessage(applicant, app, input(11))).message;
  await service.sendMessage(owner, app, input(12));
  assert.equal((await service.unreadCount(owner)).unreadCount, 2);
  await Promise.all([last, first].map((m) => service.markRead(owner, app, { lastReadMessageId: m.id })));
  const read = await service.markRead(owner, app, { lastReadMessageId: first.id });
  assert.equal(read.lastReadMessageId, last.id);
  assert.equal(read.unreadCount, 0);
  const foreign = (await service.sendMessage(owner, otherApp, input(13))).message;
  await assert.rejects(service.markRead(owner, app, { lastReadMessageId: foreign.id }), error("INVALID_INPUT"));
});

test("plain text preserved, blank rejected, no unapproved 2000 character limit", async () => {
  const { service } = fixture();
  await assert.rejects(service.sendMessage(owner, app, input(10, " \n\u3000")), error("INVALID_INPUT"));
  const body = " <script>alert(1)</script> " + "a".repeat(2001);
  const result = await service.sendMessage(owner, app, input(11, body));
  assert.equal(result.message.body, body);
  assert.equal(Object.hasOwn(result.message.sender, "email"), false);
});

test("missing fixed participant fails closed, never uses current project owner", async () => {
  const repository = createMemoryRepository({ users: [], conversations: [{ id: app, applicantId: applicant, ownerId: owner }] });
  await assert.rejects(createChatService(repository).listMessages(applicant, app), error("CHAT_DEPENDENCY_UNAVAILABLE"));
});

test("Outbox write failure rolls back message in transaction", async () => {
  const { repository } = fixture();
  const failing = { transaction: (fn) => repository.transaction((tx) => fn({ ...tx,
    appendEvent: async () => { throw new Error("outbox unavailable"); },
  })) };
  await assert.rejects(createChatService(failing).sendMessage(owner, app, input(10)), /outbox unavailable/);
  assert.equal(repository.snapshot().messages.length, 0);
});

test("withdrawn sender display hides profile, while new-send policy remains unresolved", async () => {
  const { repository } = fixture();
  const seed = repository.snapshot();
  seed.users.find((u) => u.id === owner).status = "WITHDRAWN";
  seed.messages.push({ id: key(99), applicationId: app, senderId: owner, clientMessageId: key(98),
    body: "existing", createdAt: "2026-12-07T00:00:00.000Z" });
  const service = createChatService(createMemoryRepository(seed));
  const result = await service.listMessages(applicant, app);
  assert.deepEqual(result.items[0].sender, { id: owner, nickname: "(알 수 없음)", avatarUrl: null });
  await assert.rejects(service.sendMessage(applicant, app, input(10)), error("CHAT_DEPENDENCY_UNAVAILABLE"));
});

test("read-only conversation retains history/read operations and accepted retry", async () => {
  const { service, repository } = fixture();
  const sent = await service.sendMessage(applicant, app, input(10));
  const seed = repository.snapshot();
  seed.conversations.find((c) => c.id === app).applicationStatus = "rejected";
  const readonly = createChatService(createMemoryRepository(seed));
  assert.equal((await readonly.listMessages(owner, app)).items.length, 1);
  assert.equal((await readonly.markRead(owner, app, { lastReadMessageId: sent.message.id })).unreadCount, 0);
  assert.equal((await readonly.sendMessage(applicant, app, input(10))).created, false);
  await assert.rejects(readonly.sendMessage(applicant, app, input(11)), error("CHAT_READ_ONLY"));
});
