import test from "node:test";
import assert from "node:assert/strict";
import { lifecycleRepository } from "./lifecycle-repository.js";
import { createChatRepository } from "./repository.js";

test("leave preserves the first closer, clears only the actor's pin and never deletes messages", async () => {
  const calls = [];
  const db = {
    chatLifecycle: {
      upsert: async (args) => { calls.push(["state", args]); return { id: "state" }; },
      updateMany: async (args) => { calls.push(["close", args]); },
    },
    chatPreference: { upsert: async (args) => { calls.push(["preference", args]); } },
  };
  const scope = { inquiryChatId: "inquiry" }, at = "2026-12-12T00:00:00.000Z";
  await lifecycleRepository(db).leaveChat(scope, "actor", at);
  assert.deepEqual(calls[0][1], { where: scope, create: scope, update: {} });
  assert.deepEqual(calls[1][1].where, { id: "state", closedAt: null });
  assert.equal(calls[1][1].data.closedById, "actor");
  assert.deepEqual(calls[2][1].where, { lifecycleId_userId: { lifecycleId: "state", userId: "actor" } });
  assert.equal(calls[2][1].update.pinnedAt, null);
  assert.equal(calls[2][1].update.leftAt.toISOString(), at);
});

test("inquiry lifecycle writes use the same parent-first row locks and fresh snapshots as sends", async () => {
  const sql = [];
  const db = { application: {}, applicationMessage: {}, applicationChatRead: {},
    $queryRaw: async (parts) => { sql.push(parts.join("?")); return []; } };
  const repository = createChatRepository({ $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "ReadCommitted"); return fn(db);
  } });
  await repository.transaction(() => { sql.push("callback"); }, { inquiryChatId: "inquiry" });
  assert.match(sql[0], /FOR SHARE OF p/);
  assert.match(sql[1], /project_inquiry_chats.*FOR UPDATE/);
  assert.equal(sql[2], "callback");
});

test("lifecycle metadata requires the generated models rather than silently ignoring closures", async () => {
  await assert.rejects(lifecycleRepository({}).getChatState({ applicationId: "app" }, "actor"), { code: "SERVICE_UNAVAILABLE" });
});

test("a missing chat migration fails explicitly instead of returning fake chat state", async () => {
  for (const error of [{ code: "P2021" }, { code: "P2010", meta: { code: "42P01" } }]) {
    const repository = createChatRepository({ $transaction: async () => { throw error; } });
    await assert.rejects(repository.transaction(() => {}), { status: 503, code: "SERVICE_UNAVAILABLE" });
  }
});
