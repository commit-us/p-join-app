import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createChatEventBus } from "./events.js";
import { appendChatEvent } from "./outbox.js";
import { startChatKafka } from "./kafka.js";

test("SSE only invalidates the intended user and releases a disconnected listener", () => {
  const bus = createChatEventBus();
  const response = new EventEmitter();
  const writes = [];
  response.write = (value) => { writes.push(value); return true; };
  bus.subscribe("alice", response);
  bus.publish("bob");
  assert.equal(writes.length, 1);
  bus.publish("alice");
  assert.match(writes[1], /chat.changed/);
  response.emit("close");
  bus.publish("alice");
  assert.equal(writes.length, 2);
});

test("Outbox write propagates failure to its caller's transaction", async () => {
  await assert.rejects(appendChatEvent({ $executeRaw: async () => { throw new Error("DB unavailable"); } },
    { eventId: "event", key: "chat", type: "created" }), /DB unavailable/);
});

async function fixture({ dlqFails = false } = {}) {
  let handler;
  const commits = [], deadLetters = [], notices = [], seen = new Set();
  const consumer = { connect: async () => {}, subscribe: async () => {}, disconnect: async () => {},
    run: async (options) => { handler = options.eachMessage; assert.equal(options.autoCommit, false); },
    commitOffsets: async (value) => commits.push(value) };
  const admin = { connect: async () => {}, createTopics: async () => {}, disconnect: async () => {} };
  const producer = { connect: async () => {}, disconnect: async () => {}, send: async (value) => {
    if (dlqFails) throw new Error("DLQ unavailable");
    deadLetters.push(value);
  } };
  await startChatKafka({ env: { CHAT_SSE_INSTANCE_ID: "test", KAFKA_BROKERS: "localhost:9092" },
    kafkaClient: { admin: () => admin, producer: () => producer, consumer: () => consumer },
    eventBus: { publish: (id) => notices.push(id) },
    prisma: { $queryRaw: async (_sql, _consumer, id) => seen.has(id) ? [1] : [],
      $executeRaw: async (_sql, _consumer, id) => { seen.add(id); } } });
  const deliver = (value) => handler({ topic: "chat.message.created", partition: 0,
    message: { offset: "5", value: Buffer.from(value) }, heartbeat: async () => {} });
  return { deliver, commits, deadLetters, notices };
}
test("Kafka redelivery deduplicates eventId and commits the next offset", async () => {
  const f = await fixture();
  const event = JSON.stringify({ eventId: "10000000-0000-4000-8000-000000000001", schemaVersion: 1,
    type: "chat.message.created.v1", messageId: "10000000-0000-4000-8000-000000000002",
    recipientIds: ["10000000-0000-4000-8000-000000000003", "10000000-0000-4000-8000-000000000004"] });
  await f.deliver(event); await f.deliver(event);
  assert.equal(f.notices.length, 2);
  assert.equal(f.commits[0][0].offset, "6");
});
test("Invalid events reach metadata-only DLQ before source offset is committed", async () => {
  const f = await fixture();
  await f.deliver('{"body":"private message"}');
  assert.equal(f.deadLetters.length, 1);
  assert.ok(!f.deadLetters[0].messages[0].value.includes("private message"));
  assert.equal(f.commits.length, 1);
});
test("DLQ failure leaves original offset uncommitted", async () => {
  const f = await fixture({ dlqFails: true });
  await assert.rejects(f.deliver("invalid JSON"), /DLQ unavailable/);
  assert.equal(f.commits.length, 0);
});
