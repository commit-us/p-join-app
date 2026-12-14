import test from "node:test";
import assert from "node:assert/strict";

test("project unread aggregation uses two filtered queries regardless of chat count", async () => {
  const actor = "10000000-0000-4000-8000-000000000001";
  const projectId = "10000000-0000-4000-8000-000000000002";
  const calls = [];
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    $queryRaw: async (parts, ...values) => {
      calls.push({ sql: parts.join("?"), values });
      return [{ unread_count: calls.length }];
    } };
  const repository = createChatRepository({ $transaction: callback => callback(db) });
  const count = await repository.transaction(tx => tx.countAllUnread(actor, projectId));
  assert.equal(count, 3);
  assert.equal(calls.length, 2);
  for (const { sql, values } of calls) {
    assert.match(sql, /project_id = \?::uuid/);
    assert.match(sql, /cp.left_at IS NULL/);
    assert.match(sql, /m.sender_id <> \?::uuid/);
    assert.ok(values.includes(projectId));
    assert.ok(values.includes(actor));
    assert.ok(!sql.includes(projectId));
  }
});
import { createChatService } from "./service.js";
import { createChatRepository } from "./repository.js";

test("receiver history remains readable when attachment Prisma support is not yet generated", async () => {
  const chatId = "10000000-0000-4000-8000-000000000001";
  const actor = "10000000-0000-4000-8000-000000000002";
  const peer = "10000000-0000-4000-8000-000000000003";
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    chatLifecycle: { findUnique: async () => null }, chatPreference: {},
    projectInquiryChat: { findUnique: async () => ({ id: chatId, requesterId: peer, participantId: actor,
      projectId: chatId, createdAt: new Date(), project: { title: "Project", lifecycleStatus: "active" } }) },
    projectInquiryChatRead: { findUnique: async () => null },
    user: { findUnique: async () => ({ id: peer, nickname: "Sender", status: "ACTIVE" }) },
    $queryRaw: async () => [{ id: chatId, inquiryChatId: chatId, senderId: peer, clientMessageId: chatId, body: "Existing history", createdAt: new Date() }] };
  const service = createChatService(createChatRepository({ $transaction: (fn) => fn(db) }));
  const result = await service.listInquiryMessages(actor, chatId);
  assert.equal(result.items[0].body, "Existing history");
  assert.equal(result.attachmentsAvailable, false);
});

test("real inquiry repository returns 409 for a closed project without an unknown error code", async () => {
  for (const lifecycleStatus of ["completed", "stopped"]) {
    const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
      project: { findUnique: async () => ({ id: "project", lifecycleStatus }) } };
    const repository = createChatRepository({ $transaction: (operation) => operation(db) });
    await assert.rejects(repository.transaction((tx) => tx.openProjectInquiryChat({
      id: "inquiry", projectId: "project", requesterId: "requester", participantId: "owner",
    })), { status: 409, code: "CHAT_READ_ONLY" });
  }
});

test("writes acquire project/application locks before the callback with fresh statement snapshots", async () => {
  const trace = [];
  const db = { application: {}, applicationChatRead: {},
    $queryRaw: async (parts, ...values) => { trace.push(parts.join("?")); assert.equal(values[0], "app"); return []; },
    applicationMessage: {
      findFirst: async () => { trace.push("latest"); return { createdAt: new Date("2026-01-01Z") }; },
      create: async ({ data }) => { trace.push("insert"); return data; },
    } };
  const repo = createChatRepository({ $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "ReadCommitted");
    return fn(db);
  } });
  const saved = await repo.transaction(async (tx) => {
    trace.push("callback");
    return tx.insertMessage({ id: "m", applicationId: "app", createdAt: "2026-01-01T00:00:00.000Z" });
  }, { applicationId: "app" });
  assert.ok(trace[0].includes("FOR SHARE OF p"));
  assert.ok(trace[1].includes("FOR UPDATE"));
  assert.deepEqual(trace.slice(2), ["callback", "latest", "insert"]);
  assert.equal(saved.createdAt, "2026-01-01T00:00:00.001Z");
  assert.ok(trace.every((sql) => !sql.includes("UPDATE applications SET")));
  await assert.rejects(repo.transaction((tx) => tx.insertMessage({ applicationId: "other" }), { applicationId: "app" }), TypeError);
});

test("confirmed P2010/40001 retries a fresh transaction; unrelated raw SQL errors do not retry", async () => {
  for (const shape of [{ code: "40001" }, { driverAdapterError: { cause: { originalCode: "40001" } } }]) {
    let attempts = 0;
    const prisma = { $transaction: async (fn, options) => {
      assert.equal(options.isolationLevel, "Serializable"); attempts++;
      return fn({ application: {}, applicationMessage: {}, applicationChatRead: {} });
    } };
    const value = await createChatRepository(prisma).transaction(async () => {
      if (attempts === 1) throw { code: "P2010", meta: shape };
      return "committed";
    });
    assert.equal(value, "committed"); assert.equal(attempts, 2);
  }
  for (const code of ["42601", "25P02"]) {
    let attempts = 0;
    const failure = { code: "P2010", meta: { code } };
    const repo = createChatRepository({ $transaction: async () => { attempts++; throw failure; } });
    await assert.rejects(repo.transaction(() => {}), (error) => error === failure);
    assert.equal(attempts, 1);
  }
});

test("raw serialization conflict still exhausts at the existing three attempts", async () => {
  let attempts = 0;
  const repo = createChatRepository({ $transaction: async () => {
    attempts++; throw { code: "P2010", meta: { code: "40001" } };
  } });
  await assert.rejects(repo.transaction(() => {}), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(attempts, 3);
});

test("message cursor uses a parameterized tuple bound and index-compatible ordering", async () => {
  const calls = [];
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    $queryRaw: async (parts, ...values) => { calls.push({ sql: parts.join("?"), values }); return []; } };
  const repo = createChatRepository({ $transaction: (fn) => fn(db) });
  const before = { id: "boundary-id", createdAt: "2026-12-10T10:00:00.000Z" };
  await repo.transaction((tx) => tx.listMessages("support-id", { before, take: 30 }));
  await repo.transaction((tx) => tx.listMessages("support-id", { take: 30 }));
  assert.ok(calls[0].sql.includes("(created_at, id) <"));
  assert.ok(!calls[0].sql.includes(" OR "));
  assert.ok(calls[0].sql.includes("ORDER BY created_at DESC, id DESC LIMIT"));
  assert.equal(calls[0].values[0], "support-id");
  assert.equal(calls[0].values[2], before.id);
  assert.equal(calls[0].values[3], 30);
  assert.ok(!calls[1].sql.includes("(created_at, id) <"));
});

test("repeated senders share one safe profile lookup per transaction", async () => {
  let calls = 0;
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    user: { findUnique: async ({ select }) => {
      calls++;
      assert.deepEqual(Object.keys(select).sort(), ["id", "nickname", "profileImageKey", "status"]);
      return { id: "sender", nickname: "private-old-name", status: "WITHDRAWN", profileImageKey: "private-key" };
    } } };
  const repo = createChatRepository({ $transaction: async (fn) => fn(db) });
  await repo.transaction(async (tx) => {
    const users = await Promise.all(Array.from({ length: 30 }, () => tx.getUser("sender")));
    assert.equal(users[0].avatarUrl, null);
  });
  assert.equal(calls, 1);
  await repo.transaction((tx) => tx.getUser("sender"));
  assert.equal(calls, 2);
});

test("project inquiry unread count uses its read pointer and excludes the current sender", async () => {
  const chatId = "10000000-0000-4000-8000-000000000003";
  const actor = "10000000-0000-4000-8000-000000000001";
  let countWhere;
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    projectInquiryChatRead: { findUnique: async ({ where }) => {
      assert.deepEqual(where, { inquiryChatId_userId: { inquiryChatId: chatId, userId: actor } });
      return null;
    } },
    projectInquiryMessage: { count: async ({ where }) => { countWhere = where; return 4; } } };
  const repo = createChatRepository({ $transaction: (callback) => callback(db) });
  const result = await repo.transaction((tx) => tx.countInquiryUnread(chatId, actor));
  assert.equal(result, 4);
  assert.equal(countWhere.inquiryChatId, chatId);
  assert.deepEqual(countWhere.senderId, { not: actor });
});

test("application and inquiry summaries and unread counts use bounded parameterized queries", async () => {
  const actor = "10000000-0000-4000-8000-000000000001";
  const app = "10000000-0000-4000-8000-000000000002";
  const calls = [];
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    $queryRaw: async (strings, ...values) => {
      const sql = strings.join("?"); calls.push({ sql, values });
      if (sql.includes("SELECT count(*)::int AS unread_count")) {
        return [{ unread_count: sql.includes("project_inquiry_messages") ? 2 : 3 }];
      }
      return Array.from({ length: 4 }, () => ({ id: app, created_at: new Date("2026-01-01Z"), project_id: app,
        title: "Synthetic", peer_id: app, peer_name: "(알 수 없음)", peer_avatar: null, message_id: app,
        sender_id: app, client_message_id: app, body: "literal text", message_at: new Date("2026-01-01Z"),
        sender_name: "(알 수 없음)", sender_avatar: null, unread_count: 3 }));
    } };
  const prisma = { $transaction: async (fn) => fn(db) };
  const service = createChatService(createChatRepository(prisma));
  const result = await service.listChats(actor, { limit: 3 });
  assert.equal(calls.length, 2);
  assert.equal(result.items.length, 3);
  assert.ok(result.nextCursor);
  assert.equal(result.items[0].applicationId, app);
  assert.equal(result.items[0].lastMessage.sender.nickname, "(알 수 없음)");
  assert.equal(result.items[0].participant.avatarUrl, null);
  assert.equal(Object.hasOwn(result.items[0], "createdAt"), false);
  assert.equal((await service.unreadCount(actor)).unreadCount, 5);
  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.ok(!call.sql.includes(actor));
    assert.ok(call.values.includes(actor));
  }
  assert.ok(calls[0].sql.includes("owner_participant_id"));
  assert.ok(calls[1].sql.includes("project_inquiry_chats"));
  assert.ok(calls[2].sql.includes("application_messages"));
  assert.ok(calls[3].sql.includes("project_inquiry_messages"));
});
