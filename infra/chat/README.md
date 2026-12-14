# Chat event delivery

Message API → PostgreSQL transaction (message + outbox_events) → Debezium pgoutput CDC → Kafka chat.message.created → per-instance consumer → authenticated SSE → REST catch-up.

## Local startup (PowerShell, repository root)

```powershell
npm.cmd ci
npm.cmd run dev:chat
```

`dev:chat` loads the root .env, checks that DATABASE_URL targets the local Compose database, starts Docker services, applies migrations, generates Prisma, waits for Connect, registers the connector and waits for its tasks to become RUNNING. It then launches both API and web with Kafka mode enabled. Docker Desktop must already be running. The script stops on failure and does not edit .env. Package installation is a separate first-time step.

Use `npm.cmd run chat:setup` to prepare infrastructure without launching the apps, `npm.cmd run chat:status` for service/connector status, and `npm.cmd run chat:stop` to stop Kafka and Connect while preserving PostgreSQL and volumes. Ctrl+C stops the development apps; Docker services remain available for the next run.

Registration follows the migration; the connector captures only public.outbox_events. Existing local Docker database credentials are in docker-compose.yml; this connector configuration is for that local database only. Production needs its own restricted replication user, secrets, TLS/SASL and broker replication settings. Do not apply this local configuration to production.

Check connector and task state are RUNNING, then use two signed-in browsers and send a message in an existing authorized conversation. Check a row in outbox_events, Kafka record, recipient screen update and the sender's read receipt. Stop Connect, send another message, restart Connect, and confirm catch-up without duplicate messages. Restart the API and verify reconnect/REST recovery. These infrastructure checks require a working Docker engine and are not implied by unit tests.

## Guarantees and recovery

- Kafka mode enables the Outbox adapter: its insert uses the message transaction client. Insert failure rolls back the message. No API-side Kafka publish is used in this mode.
- Both application and inquiry messages carry metadata only: eventId, messageId, conversation ID, participants and schema version. Read changes use the same topic with type chat.read.updated.v1. Partition keys are conversation IDs.
- Debezium uses durable Kafka Connect offsets and a PostgreSQL replication slot. Connector errors halt processing (`errors.tolerance=none`) instead of dropping rows. Monitor connector state, slot WAL retention, Kafka lag and disk use.
- Each SSE API node MUST have a unique, stable CHAT_SSE_INSTANCE_ID. Its independent Kafka group receives every event for local SSE connections. Never share a group between SSE nodes. Reusing an ID concurrently breaks delivery fan-out.
- Consumers attempt processing three times; successful eventIds are recorded per consumer in chat_event_receipts. SSE invalidations are idempotent. A crash between notification and receipt can repeat an invalidation; the message API merges by message ID.
- Exhausted failures go to `chat.message.created.pjoin-chat-sse-<instance>.dlq`, with metadata and source position only. Source offset advances only after processing or acknowledged DLQ publication. DLQ failure throws and leaves the source offset uncommitted. Alert on DLQ records; use source topic/partition/offset to locate the original record and republish after fixing the cause, with the original eventId. Retain source records long enough for incident recovery.
- SSE is a refresh signal, not durable message delivery. Reconnect and visibility restore fetch PostgreSQL history; 30-second reconciliation covers missed invalidations. The session is reauthenticated on reconnect at least once a minute. The API must be reachable through a streaming proxy with buffering disabled and an idle timeout longer than heartbeat.
- Keep Outbox rows until CDC health and replay needs are understood. No destructive automatic cleanup is enabled. Receipt retention must cover Kafka replay retention; deleting receipts may repeat refreshes safely. No business action is executed by this consumer.
- With CHAT_EVENT_TRANSPORT unset, local SSE works in one API process, without Outbox/Kafka guarantees. Explicit Kafka mode fails startup if its dependency, broker or required instance configuration is unavailable.

## Verification status

The implementation includes automated checks for transaction failure propagation, consumer deduplication, next-offset commits, metadata-only DLQ and refusal to commit when DLQ publication fails. Full Docker/CDC/Kafka verification must be performed on an environment with Docker access and npm network access; see the handoff notes in the accompanying response.

References: https://debezium.io/documentation/reference/3.0/transformations/outbox-event-router.html and https://kafka.js.org/docs/consuming
