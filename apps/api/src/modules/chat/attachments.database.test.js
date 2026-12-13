import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createChatRepository } from "./repository.js";
import { createChatService } from "./service.js";
import { safeDatabaseDiagnostic } from "./test-support/diagnostic.js";

const url = process.env.PJOIN_CHAT_TEST_DATABASE_URL;
test("local PostgreSQL persists attachment association and receiver history/read state", {
  skip: !url && "PJOIN_CHAT_TEST_DATABASE_URL is not configured",
}, async () => {
  const target = new URL(url);
  assert.ok(["127.0.0.1", "localhost"].includes(target.hostname));
  assert.ok(!target.searchParams.has("host") && !target.searchParams.has("hostaddr"));
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const requester = randomUUID(), owner = randomUUID(), outsider = randomUUID(), project = randomUUID();
  let created = false;
  try {
    await db.$transaction(async (tx) => {
      for (const userId of [requester, owner, outsider]) await tx.user.create({ data: { id: userId, nickname: `chat-file-${userId}` } });
      await tx.project.create({ data: { id: project, ownerId: owner, title: "Disposable attachment test", description: "Synthetic fixtures", lifecycleStatus: "active" } });
    });
    created = true;
    const service = createChatService(createChatRepository(db));
    const chat = await service.openProjectInquiryChat(requester, project, owner);
    const scope = { inquiryChatId: chat.inquiryChatId };
    const file = await service.saveAttachment(requester, scope, {
      originalName: "example.js", mediaType: "text/plain", sizeBytes: 10, storageKey: randomUUID(),
    });
    await assert.rejects(service.getAttachment(owner, scope, file.id), { code: "NOT_FOUND" });
    const payload = { clientMessageId: randomUUID(), body: "", attachmentIds: [file.id] };
    const sent = await service.sendInquiryMessage(requester, chat.inquiryChatId, payload);
    assert.equal((await service.sendInquiryMessage(requester, chat.inquiryChatId, payload)).created, false);
    const received = await service.listInquiryMessages(owner, chat.inquiryChatId);
    assert.equal(received.items[0].attachments[0].id, file.id);
    assert.equal((await service.getAttachment(owner, scope, file.id)).inquiryMessageId, sent.message.id);
    await assert.rejects(service.getAttachment(outsider, scope, file.id), { code: "FORBIDDEN" });
    assert.equal((await service.listInquiryMessages(requester, chat.inquiryChatId)).items[0].deliveryState, "sent");
    await service.markInquiryRead(owner, chat.inquiryChatId, { lastReadMessageId: sent.message.id });
    assert.equal((await service.listInquiryMessages(requester, chat.inquiryChatId)).items[0].deliveryState, "read");
  } catch (error) {
    throw new Error(JSON.stringify(safeDatabaseDiagnostic(error)));
  } finally {
    try {
      if (created) {
        await db.project.delete({ where: { id: project } });
        try { assert.equal(await db.chatAttachment.count({ where: { uploaderId: requester } }), 0); }
        finally { await db.user.deleteMany({ where: { id: { in: [requester, owner, outsider] } } }); }
      }
    } finally { await db.$disconnect(); }
  }
});
