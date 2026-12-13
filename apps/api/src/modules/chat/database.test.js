import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createChatRepository } from "./repository.js";
import { createChatService } from "./service.js";

// Requires an explicitly selected, migrated local development DB. Never migrates
// or deletes preexisting rows. Fixtures commit once; service calls use independent
// real transactions. Only these fixture IDs are removed in finally.
const url = process.env.PJOIN_CHAT_TEST_DATABASE_URL;
test("PostgreSQL persists support chat with fixed participants, retry and monotonic reads", {
  skip: !url && "PJOIN_CHAT_TEST_DATABASE_URL is not configured",
}, async () => {
  const target = new URL(url);
  assert.ok(["127.0.0.1", "localhost"].includes(target.hostname), "Only local PostgreSQL is allowed");
  assert.equal(target.searchParams.has("host"), false, "No alternate host override");
  assert.equal(target.searchParams.has("hostaddr"), false, "No alternate host override");
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  let fixtures;
  try {
    fixtures = await db.$transaction(async (tx) => {
      const a = await tx.user.create({ data: { nickname: `chat-test-${randomUUID()}` } });
      const b = await tx.user.create({ data: { nickname: `chat-test-${randomUUID()}` } });
      const c = await tx.user.create({ data: { nickname: `chat-test-${randomUUID()}` } });
      const project = await tx.project.create({ data: { ownerId: b.id, title: "Chat database test", description: "Synthetic test fixtures", lifecycleStatus: "active" } });
      const application = await tx.application.create({ data: { projectId: project.id, applicantId: a.id,
        ownerParticipantId: b.id, comment: "Synthetic test", privacyConsentAt: new Date(), privacyConsentVersion: "test-only" } });
      return { a, b, c, project, application };
    });
      const { a, b, c, project, application } = fixtures;
      const service = createChatService(createChatRepository(db));
      await db.project.update({ where: { id: project.id }, data: { ownerId: c.id } });
      assert.equal((await service.listChats(b.id)).items[0].applicationId, application.id);
      assert.equal((await service.listChats(c.id)).items.length, 0);
      await assert.rejects(service.listMessages(c.id, application.id), { code: "FORBIDDEN" });
      const payload = { clientMessageId: randomUUID(), body: "<b>literal text</b>" };
      const first = await service.sendMessage(a.id, application.id, payload);
      assert.equal((await service.sendMessage(a.id, application.id, payload)).created, false);
      await assert.rejects(service.sendMessage(a.id, application.id, { ...payload, body: "different" }), { code: "IDEMPOTENCY_CONFLICT" });
      const second = await service.sendMessage(a.id, application.id, { clientMessageId: randomUUID(), body: "second" });
      assert.equal((await service.unreadCount(b.id)).unreadCount, 2);
      await service.markRead(b.id, application.id, { lastReadMessageId: second.message.id });
      assert.equal((await service.markRead(b.id, application.id, { lastReadMessageId: first.message.id })).lastReadMessageId, second.message.id);
      assert.equal((await service.unreadCount(b.id)).unreadCount, 0);
      await db.application.update({ where: { id: application.id }, data: { status: "rejected" } });
      await assert.rejects(service.sendMessage(a.id, application.id, { clientMessageId: randomUUID(), body: "blocked" }), { code: "CHAT_READ_ONLY" });
      assert.equal((await service.listMessages(b.id, application.id)).items.length, 2);
  } finally {
    try {
      if (fixtures) {
        const { a, b, c, project, application } = fixtures;
        await db.$transaction(async (tx) => {
          await tx.project.delete({ where: { id: project.id } });
          await tx.user.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
        });
        assert.equal(await db.applicationMessage.count({ where: { applicationId: application.id } }), 0);
        assert.equal(await db.applicationChatRead.count({ where: { applicationId: application.id } }), 0);
        assert.equal(await db.user.count({ where: { id: { in: [a.id, b.id, c.id] } } }), 0);
        console.log(JSON.stringify({ databaseTestFixtureCleanup: "verified", remainingFixtures: 0 }));
      }
    } finally { await db.$disconnect(); }
  }
});
