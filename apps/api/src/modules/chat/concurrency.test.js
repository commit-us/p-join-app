import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createChatRepository } from "./repository.js";
import { createChatService } from "./service.js";
import { safeDatabaseDiagnostic } from "./test-support/diagnostic.js";

const url = process.env.PJOIN_CHAT_TEST_DATABASE_URL;
test("local PostgreSQL concurrency, constraints and query measurements", {
  skip: !url && "PJOIN_CHAT_TEST_DATABASE_URL missing", timeout: 120000,
}, async (t) => {
  const target = new URL(url);
  assert.ok(["localhost", "127.0.0.1"].includes(target.hostname));
  assert.ok(!target.searchParams.has("host") && !target.searchParams.has("hostaddr"));
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }), log: [{ emit: "event", level: "query" }] });
  let queries = [];
  // Never collect params: these can contain message bodies and credentials.
  db.$on("query", (event) => queries.push(event.query));
  const people = [randomUUID(), randomUUID(), randomUUID()];
  const [a, b, c] = people, projectId = randomUUID(), app = randomUUID(), other = randomUUID();
  let seeded = false;
  const service = createChatService(createChatRepository(db));
  const send = (body, clientMessageId = randomUUID()) => service.sendMessage(a, app, { body, clientMessageId });
  const all = async (operations) => {
    // Wait for every request before cleanup, even when one request fails.
    const results = await Promise.allSettled(operations);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    return results.map((result) => result.value);
  };
  const scenario = (name, operation) => t.test(name, async () => {
    try { await operation(); }
    catch (error) {
      // Do not expose full Prisma errors through node:test's default formatter.
      throw new Error(JSON.stringify({ scenario: name, error: safeDatabaseDiagnostic(error) }));
    }
  });
  try {
    await db.$transaction(async (tx) => {
      for (const id of people) await tx.user.create({ data: { id, nickname: `chat-concurrency-${id}` } });
      await tx.project.create({ data: { id: projectId, ownerId: b, title: "Chat concurrency test", description: "Disposable local fixtures", lifecycleStatus: "active" } });
      for (const [id, applicantId] of [[app, a], [other, c]]) await tx.application.create({ data: {
        id, projectId, applicantId, ownerParticipantId: b, comment: "Synthetic", privacyConsentAt: new Date(), privacyConsentVersion: "test-only",
      } });
    });
    seeded = true;
    await scenario("same retry key produces one identical message", async () => {
      const key = randomUUID();
      const results = await all(Array.from({ length: 3 }, () => send("same", key)));
      assert.equal(new Set(results.map((r) => r.message.id)).size, 1);
      assert.equal(await db.applicationMessage.count({ where: { applicationId: app, clientMessageId: key } }), 1);
    });
    await scenario("different bodies on one key consistently conflict", async () => {
      const key = randomUUID();
      const results = await Promise.allSettled([send("one", key), send("two", key)]);
      for (const result of results) if (result.status === "rejected" && result.reason.code !== "IDEMPOTENCY_CONFLICT") {
        console.log(JSON.stringify({ scenario: "different-bodies", error: safeDatabaseDiagnostic(result.reason) }));
      }
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(results.find((r) => r.status === "rejected").reason.code, "IDEMPOTENCY_CONFLICT");
    });
    await scenario("distinct sends and keyset pages have no duplicates or missing rows", async () => {
      await all(Array.from({ length: 3 }, (_, n) => send(`distinct-${n}`)));
      const ids = [];
      let before;
      do {
        const page = await service.listMessages(b, app, { limit: 2, ...(before ? { before } : {}) });
        ids.push(...page.items.map((m) => m.id)); before = page.nextCursor;
      } while (before);
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(ids.length, await db.applicationMessage.count({ where: { applicationId: app } }));
    });
    await scenario("reverse parallel read positions never regress; cross-application FK is enforced", async () => {
      const rows = (await service.listMessages(b, app)).items;
      await all([rows.at(-1), rows[0]].map((m) => service.markRead(b, app, { lastReadMessageId: m.id })));
      const pointer = await db.applicationChatRead.findUnique({ where: { applicationId_userId: { applicationId: app, userId: b } } });
      assert.equal(pointer.lastReadMessageId, rows.at(-1).id);
      const foreign = (await service.sendMessage(c, other, { body: "other", clientMessageId: randomUUID() })).message;
      await assert.rejects(service.markRead(b, app, { lastReadMessageId: foreign.id }), { code: "INVALID_INPUT" });
      await assert.rejects(db.applicationChatRead.update({ where: { applicationId_userId: { applicationId: app, userId: b } }, data: { lastReadMessageId: foreign.id } }), { code: "P2003" });
    });
    await scenario("send and read race leaves accurate unread count", async () => {
      const latest = (await service.listMessages(b, app)).items.at(-1);
      const results = await Promise.allSettled([send("read-race"), service.markRead(b, app, { lastReadMessageId: latest.id })]);
      for (const [index, result] of results.entries()) if (result.status === "rejected") {
        console.log(JSON.stringify({ stage: index === 0 ? "send" : "markRead", error: safeDatabaseDiagnostic(result.reason) }));
        throw result.reason;
      }
      const unread = (await service.unreadCount(b)).unreadCount;
      console.log(JSON.stringify({ stage: "unread-assertion", actual: unread, expected: 2 }));
      assert.equal(unread, 2); // new app message + other application's message
    });
    await scenario("owner transfer never changes fixed access or unread membership", async () => {
      await all([db.project.update({ where: { id: projectId }, data: { ownerId: c } }), service.listMessages(b, app)]);
      await assert.rejects(service.listMessages(c, app), { code: "FORBIDDEN" });
      assert.ok(!(await service.listChats(c)).items.some((chat) => chat.applicationId === app));
      assert.equal((await service.unreadCount(c)).unreadCount, 0);
    });
    await scenario("parallel sends are blocked in every readonly state", async () => {
      for (const [status, lifecycleStatus] of [["rejected", "active"], ["cancelled", "active"], ["pending", "completed"], ["approved", "stopped"]]) {
        await db.application.update({ where: { id: app }, data: { status } });
        await db.project.update({ where: { id: projectId }, data: { lifecycleStatus } });
        const count = await db.applicationMessage.count({ where: { applicationId: app } });
        const results = await Promise.allSettled([send("blocked"), send("blocked")]);
        assert.ok(results.every((r) => r.status === "rejected" && r.reason.code === "CHAT_READ_ONLY"));
        assert.equal(await db.applicationMessage.count({ where: { applicationId: app } }), count);
      }
    });
    await scenario("query counts, p50/p95 and actual query plans on 2000 messages", async () => {
      for (let n = 0; n < 30; n++) {
        const userId = randomUUID(); people.push(userId);
        await db.user.create({ data: { id: userId, nickname: `chat-benchmark-${userId}` } });
        await db.application.create({ data: { projectId, applicantId: userId, ownerParticipantId: b,
          comment: "Synthetic benchmark", privacyConsentAt: new Date(), privacyConsentVersion: "test-only" } });
      }
      await db.applicationMessage.createMany({ data: Array.from({ length: 2000 }, (_, i) => ({
        id: randomUUID(), applicationId: app, senderId: a, clientMessageId: randomUUID(), body: "synthetic", createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 4)),
      })) });
      const readTarget = (await service.listMessages(b, app)).items.at(-1).id;
      for (const [name, operation] of [["list", () => service.listChats(b)], ["messages", () => service.listMessages(b, app)],
        ["unread", () => service.unreadCount(b)], ["read", () => service.markRead(b, app, { lastReadMessageId: readTarget })]]) {
        const times = [], counts = [];
        for (let i = 0; i < 20; i++) {
          queries = []; const started = performance.now(); await operation();
          times.push(performance.now() - started); counts.push(queries.length);
        }
        times.sort((x, y) => x - y);
        console.log(JSON.stringify({ operation: name, samples: 20, p50ms: times[9], p95ms: times[18], minQueries: Math.min(...counts), maxQueries: Math.max(...counts) }));
        console.log(JSON.stringify({ operation: name, sqlTemplates: [...new Set(queries)] }));
      }
      const boundary = { createdAt: new Date(Date.UTC(2026, 0, 1) + 250), id: randomUUID() };
      const baseline = await db.applicationMessage.findMany({ where: { applicationId: app, OR: [
        { createdAt: { lt: boundary.createdAt } }, { createdAt: boundary.createdAt, id: { lt: boundary.id } },
      ] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30 });
      const improved = await createChatRepository(db).transaction((tx) => tx.listMessages(app, {
        before: { ...boundary, createdAt: boundary.createdAt.toISOString() }, take: 30,
      }));
      assert.deepEqual(improved.map((m) => m.id), baseline.map((m) => m.id));
      // Compare query-only cursor cost separately from the API timings above.
      // Both variants return the same columns, cursor boundary and page size.
      const cursorBefore = () => db.applicationMessage.findMany({ where: { applicationId: app, OR: [
        { createdAt: { lt: boundary.createdAt } }, { createdAt: boundary.createdAt, id: { lt: boundary.id } },
      ] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30 });
      const cursorAfter = () => db.$queryRaw`
        SELECT id, application_id, sender_id, client_message_id, body, created_at
        FROM application_messages WHERE application_id = ${app}::uuid
        AND (created_at, id) < (${boundary.createdAt}::timestamp, ${boundary.id}::uuid)
        ORDER BY created_at DESC, id DESC LIMIT 30`;
      const cursorSamples = { before: [], after: [] };
      const cursorCounts = { before: [], after: [] };
      await cursorBefore(); await cursorAfter();
      for (let i = 0; i < 20; i++) {
        // Alternate order to reduce a systematic warm-cache advantage.
        for (const variant of i % 2 ? ["after", "before"] : ["before", "after"]) {
          queries = [];
          const started = performance.now();
          await (variant === "before" ? cursorBefore() : cursorAfter());
          cursorSamples[variant].push(performance.now() - started);
          cursorCounts[variant].push(queries.length);
        }
      }
      for (const variant of ["before", "after"]) {
        const values = cursorSamples[variant].sort((a, b) => a - b);
        console.log(JSON.stringify({ operation: "cursor-query", variant, samples: 20,
          p50ms: values[9], p95ms: values[18], minQueries: Math.min(...cursorCounts[variant]),
          maxQueries: Math.max(...cursorCounts[variant]) }));
      }
      const plansBefore = await db.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT id, application_id, sender_id, client_message_id, body, created_at
        FROM application_messages WHERE application_id = ${app}::uuid
        AND (created_at < ${boundary.createdAt}::timestamp OR (created_at = ${boundary.createdAt}::timestamp AND id < ${boundary.id}::uuid))
        ORDER BY created_at DESC, id DESC LIMIT 30`;
      const plansAfter = await db.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT id, application_id, sender_id, client_message_id, body, created_at
        FROM application_messages WHERE application_id = ${app}::uuid
        AND (created_at, id) < (${boundary.createdAt}::timestamp, ${boundary.id}::uuid)
        ORDER BY created_at DESC, id DESC LIMIT 30`;
      console.log(JSON.stringify({ keysetPlanBefore: plansBefore, keysetPlanAfter: plansAfter }));
      const constraints = await db.$queryRaw`SELECT conname, contype::text AS contype FROM pg_constraint WHERE conrelid IN ('application_messages'::regclass, 'application_chat_reads'::regclass)`;
      assert.ok(constraints.some((r) => r.contype === "u"));
      console.log(JSON.stringify({ constraints }));
    });
  } finally {
    try {
      if (seeded) {
        await db.$transaction(async (tx) => {
          await tx.project.delete({ where: { id: projectId } });
          await tx.user.deleteMany({ where: { id: { in: people } } });
        });
        assert.equal(await db.applicationMessage.count({ where: { applicationId: { in: [app, other] } } }), 0);
        assert.equal(await db.applicationChatRead.count({ where: { applicationId: { in: [app, other] } } }), 0);
        assert.equal(await db.application.count({ where: { projectId } }), 0);
        assert.equal(await db.user.count({ where: { id: { in: people } } }), 0);
        console.log(JSON.stringify({ fixtureCleanup: "verified", remainingFixtures: 0 }));
      }
    } finally {
      await db.$disconnect();
    }
  }
});
