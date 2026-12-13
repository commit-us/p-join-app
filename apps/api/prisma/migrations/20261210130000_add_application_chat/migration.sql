CREATE TABLE "application_messages" (
  "id" UUID PRIMARY KEY,
  "application_id" UUID NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sender_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "client_message_id" UUID NOT NULL,
  "body" TEXT NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" TIMESTAMP(3) NOT NULL,
  UNIQUE ("application_id", "sender_id", "client_message_id"),
  UNIQUE ("application_id", "id")
);
CREATE INDEX "application_messages_application_id_created_at_id_idx" ON "application_messages"("application_id", "created_at", "id");
CREATE TABLE "application_chat_reads" (
  "application_id" UUID NOT NULL REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "last_read_message_id" UUID NOT NULL,
  "read_at" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("application_id", "user_id"),
  FOREIGN KEY ("application_id", "last_read_message_id") REFERENCES "application_messages"("application_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE
);
