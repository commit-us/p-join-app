import { setTimeout as delay } from "node:timers/promises";

const topic = "chat.message.created";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function decodeChatEvent(message) {
  const event = JSON.parse(message.value.toString());
  if (!uuid.test(event.eventId) || event.schemaVersion !== 1 ||
      !["chat.message.created.v1", "project.inquiry.message.created.v1", "chat.read.updated.v1", "chat.closed.v1"].includes(event.type) ||
      (event.type !== "chat.closed.v1" && !uuid.test(event.messageId)) || !Array.isArray(event.recipientIds) || event.recipientIds.length !== 2 ||
      !event.recipientIds.every((id) => uuid.test(id))) throw new Error("INVALID_CHAT_EVENT");
  return event;
}

// Each API instance has its own stable consumer group so every SSE node gets
// every event. A shared group would deliver to only one node and lose fan-out.
export async function startChatKafka({ prisma, eventBus, env = process.env, kafkaClient }) {
  const instance = env.CHAT_SSE_INSTANCE_ID;
  const brokers = env.KAFKA_BROKERS?.split(",").map((value) => value.trim()).filter(Boolean);
  if (!instance || !/^[a-zA-Z0-9_-]{1,80}$/.test(instance) || !brokers?.length) {
    throw new Error("Kafka chat requires KAFKA_BROKERS and a unique stable CHAT_SSE_INSTANCE_ID");
  }
  const kafka = kafkaClient ?? new (await import("kafkajs")).Kafka({ clientId: `pjoin-chat-${instance}`, brokers });
  const groupId = `pjoin-chat-sse-${instance}`;
  const dlq = `${topic}.${groupId}.dlq`;
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({ topics: [topic, dlq].map((name) => ({ topic: name, numPartitions: 3,
      replicationFactor: Number(env.KAFKA_REPLICATION_FACTOR ?? 1) })) });
  } finally { await admin.disconnect(); }
  const producer = kafka.producer({ idempotent: true, maxInFlightRequests: 1 });
  const consumer = kafka.consumer({ groupId });
  await producer.connect();
  try {
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({ autoCommit: false, eachMessage: async ({ topic: source, partition, message, heartbeat }) => {
      let event;
      let failure;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          event = decodeChatEvent(message);
          const existing = await prisma.$queryRaw`SELECT 1 FROM chat_event_receipts
            WHERE consumer_id = ${groupId} AND event_id = ${event.eventId}::uuid`;
          if (!existing.length) {
            for (const recipient of event.recipientIds) eventBus.publish(recipient);
            await prisma.$executeRaw`INSERT INTO chat_event_receipts (consumer_id, event_id)
              VALUES (${groupId}, ${event.eventId}::uuid) ON CONFLICT DO NOTHING`;
          }
          failure = null;
          break;
        } catch (error) {
          failure = error;
          await heartbeat();
          if (attempt < 2) await delay(250 * 2 ** attempt);
        }
      }
      if (failure) {
        // No original message body or payload in the DLQ. Failure to publish
        // throws BEFORE commit, preserving the source event for redelivery.
        await producer.send({ topic: dlq, acks: -1, messages: [{ key: event?.eventId ?? `${partition}:${message.offset}`,
          value: JSON.stringify({ eventId: event?.eventId, messageId: event?.messageId,
            applicationId: event?.applicationId, inquiryChatId: event?.inquiryChatId,
            reason: failure.message === "INVALID_CHAT_EVENT" ? "INVALID_CHAT_EVENT" : "CHAT_EVENT_PROCESSING_FAILED",
            sourceTopic: source, partition, offset: message.offset, consumerId: groupId }) }] });
      }
      await consumer.commitOffsets([{ topic: source, partition, offset: (BigInt(message.offset) + 1n).toString() }]);
    } });
  } catch (error) {
    await consumer.disconnect();
    await producer.disconnect();
    throw error;
  }
  return async () => { await consumer.disconnect(); await producer.disconnect(); };
}
