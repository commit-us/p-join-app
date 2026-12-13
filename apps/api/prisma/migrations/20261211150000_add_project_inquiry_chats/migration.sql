CREATE TABLE "project_inquiry_chats" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "project_id" UUID NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "requester_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "participant_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_inquiry_chats_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_inquiry_chats_no_self_chat_check" CHECK ("requester_id" <> "participant_id"),
  CONSTRAINT "project_inquiry_chats_project_id_requester_id_participant_id_key"
    UNIQUE ("project_id", "requester_id", "participant_id")
);
CREATE INDEX "project_inquiry_chats_requester_id_created_at_idx" ON "project_inquiry_chats"("requester_id", "created_at");
CREATE INDEX "project_inquiry_chats_participant_id_created_at_idx" ON "project_inquiry_chats"("participant_id", "created_at");
CREATE INDEX "project_inquiry_chats_project_id_created_at_idx" ON "project_inquiry_chats"("project_id", "created_at");

CREATE TABLE "project_inquiry_messages" (
  "id" UUID NOT NULL,
  "inquiry_chat_id" UUID NOT NULL REFERENCES "project_inquiry_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sender_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "client_message_id" UUID NOT NULL,
  "body" TEXT NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_inquiry_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_inquiry_messages_inquiry_chat_id_sender_id_client_message_id_key"
    UNIQUE ("inquiry_chat_id", "sender_id", "client_message_id"),
  CONSTRAINT "project_inquiry_messages_inquiry_chat_id_id_key" UNIQUE ("inquiry_chat_id", "id")
);
CREATE INDEX "project_inquiry_messages_chat_id_created_at_id_idx"
  ON "project_inquiry_messages"("inquiry_chat_id", "created_at", "id");

CREATE TABLE "project_inquiry_chat_reads" (
  "inquiry_chat_id" UUID NOT NULL REFERENCES "project_inquiry_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "last_read_message_id" UUID NOT NULL,
  "read_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_inquiry_chat_reads_pkey" PRIMARY KEY ("inquiry_chat_id", "user_id"),
  CONSTRAINT "project_inquiry_chat_reads_chat_message_fkey"
    FOREIGN KEY ("inquiry_chat_id", "last_read_message_id")
    REFERENCES "project_inquiry_messages"("inquiry_chat_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE
);
