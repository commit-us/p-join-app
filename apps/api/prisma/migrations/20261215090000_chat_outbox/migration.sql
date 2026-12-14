CREATE TABLE outbox_events (
  id UUID PRIMARY KEY,
  aggregatetype TEXT NOT NULL,
  aggregateid TEXT NOT NULL,
  type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX outbox_events_created_at_idx ON outbox_events(created_at);
CREATE TABLE chat_event_receipts (
  consumer_id TEXT NOT NULL,
  event_id UUID NOT NULL,
  processed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (consumer_id, event_id)
);
