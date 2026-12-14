import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createChatRepository } from "./repository.js";
import { createChatService } from "./service.js";

const url = process.env.PJOIN_CHAT_TEST_DATABASE_URL;
test("PostgreSQL: inquiry continuity, personal pins and leave/send serialization with fixture-only cleanup", {
  skip: !url && "PJOIN_CHAT_TEST_DATABASE_URL is not configured",
}, async () => {
  const target = new URL(url);
  assert.ok(["127.0.0.1", "localhost"].includes(target.hostname));
  assert.ok(!target.searchParams.has("host") && !target.searchParams.has("hostaddr"));
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, connectionTimeoutMillis: 3000 }) });
  let fixtures;
  try {
    // Fail before creating anything if the new migration has not been applied.
    await db.chatLifecycle.count();
    fixtures = await db.$transaction(async (tx) => {
      const a = await tx.user.create({ data: { nickname: `chat-lifecycle-${randomUUID()}` } });
      const b = await tx.user.create({ data: { nickname: `chat-lifecycle-${randomUUID()}` } });
      const c = await tx.user.create({ data: { nickname: `chat-lifecycle-${randomUUID()}` } });
      const project = await tx.project.create({ data: { ownerId: b.id, title: "Lifecycle fixture", description: "Synthetic", lifecycleStatus: "active" } });
      const inquiry = await tx.projectInquiryChat.create({ data: { projectId: project.id, requesterId: a.id, participantId: b.id } });
      const application = await tx.application.create({ data: { projectId: project.id, applicantId: a.id,
        ownerParticipantId: b.id, comment: "Synthetic", privacyConsentVersion: "test-only", privacyConsentAt: new Date(), status: "approved" } });
      await tx.project.update({ where: { id: project.id }, data: { ownerId: c.id } });
      return { a, b, c, project, inquiry, application };
    });
    const { a, b, c, inquiry, application } = fixtures;
    const service = createChatService(createChatRepository(db));
    assert.equal((await service.resolveApplicationChat(a.id, application.id)).inquiryChatId, inquiry.id);
    assert.equal((await service.resolveApplicationChat(b.id, application.id)).inquiryChatId, inquiry.id);
    await assert.rejects(service.resolveApplicationChat(c.id, application.id), { code: "FORBIDDEN" });
    // A populated legacy support thread remains separate; an empty one is hidden.
    await service.sendMessage(a.id, application.id, { clientMessageId: randomUUID(), body: "Legacy support history" });
    await service.pinChat(a.id, { applicationId: application.id }, { pinned: true });
    const page = await service.listChats(a.id, { limit: 1 });
    assert.equal(page.items[0].applicationId, application.id);
    assert.equal((await service.listChats(a.id, { limit: 1, before: page.nextCursor })).items[0].inquiryChatId, inquiry.id);
    assert.ok((await service.listChats(b.id)).items.every((chat) => !chat.pinnedAt));
    for (const kind of ["application", "inquiry"]) {
      const scope = kind === "application" ? { applicationId: application.id } : { inquiryChatId: inquiry.id };
      const send = (actor) => kind === "application"
        ? service.sendMessage(actor, application.id, { clientMessageId: randomUUID(), body: "Synthetic" })
        : service.sendInquiryMessage(actor, inquiry.id, { clientMessageId: randomUUID(), body: "Synthetic" });
      const list = (actor) => kind === "application" ? service.listMessages(actor, application.id) : service.listInquiryMessages(actor, inquiry.id);
      const initialCount = (await list(b.id)).items.length;
      await send(b.id);
      const results = await Promise.allSettled([service.leaveChat(a.id, scope), ...Array.from({ length: 5 }, () => send(b.id))]);
      assert.equal(results[0].status, "fulfilled");
      for (const outcome of results.slice(1)) if (outcome.status === "rejected") assert.equal(outcome.reason.code, "CHAT_READ_ONLY");
      await assert.rejects(send(b.id), { code: "CHAT_READ_ONLY" });
      await assert.rejects(list(a.id), { code: "CHAT_LEFT" });
      const history = await list(b.id);
      assert.equal(history.closedById, a.id);
      assert.equal(history.items.length, initialCount + 1 + results.slice(1).filter((r) => r.status === "fulfilled").length);
      const state = await db.chatLifecycle.findUnique({ where: scope });
      await assert.rejects(db.chatLifecycle.create({ data: { id: randomUUID() } }));
      await service.leaveChat(b.id, scope);
      assert.equal((await db.chatLifecycle.findUnique({ where: scope })).closedById, a.id);
      assert.equal(await db.chatPreference.count({ where: { lifecycleId: state.id, leftAt: { not: null } } }), 2);
    }
    assert.equal((await service.listChats(a.id)).items.length, 0);
    assert.equal((await service.listChats(b.id)).items.length, 0);
    assert.equal((await service.unreadCount(a.id)).unreadCount, 0);
    assert.equal((await service.unreadCount(b.id)).unreadCount, 0);
  } finally {
    try {
      if (fixtures) {
        const { a, b, c, project, application, inquiry } = fixtures;
        const states = await db.chatLifecycle.findMany({ where: { OR: [{ applicationId: application.id }, { inquiryChatId: inquiry.id }] }, select: { id: true } });
        await db.$transaction(async (tx) => {
          await tx.project.delete({ where: { id: project.id } });
          await tx.user.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
        });
        assert.equal(await db.chatLifecycle.count({ where: { id: { in: states.map((s) => s.id) } } }), 0);
        assert.equal(await db.chatPreference.count({ where: { lifecycleId: { in: states.map((s) => s.id) } } }), 0);
      }
    } finally { await db.$disconnect(); }
  }
});
