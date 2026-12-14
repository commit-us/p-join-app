// This function receives the SAME transaction client that saved the message.
// A failed insert rejects that transaction; there is no DB/Kafka dual write.
export async function appendChatEvent(db, event) {
  await db.$executeRaw`INSERT INTO outbox_events (id, aggregatetype, aggregateid, type, payload)
    VALUES (${event.eventId}::uuid, 'chat', ${event.key}, ${event.type}, ${JSON.stringify(event)}::jsonb)`;
}
