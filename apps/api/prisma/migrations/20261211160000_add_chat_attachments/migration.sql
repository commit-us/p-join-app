CREATE TABLE "chat_attachments" (
  "id" UUID NOT NULL PRIMARY KEY,
  "uploader_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "application_id" UUID REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "inquiry_chat_id" UUID REFERENCES "project_inquiry_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "application_message_id" UUID,
  "inquiry_message_id" UUID,
  "original_name" TEXT NOT NULL,
  "media_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL CHECK ("size_bytes" > 0 AND "size_bytes" <= 52428800),
  "storage_key" TEXT NOT NULL UNIQUE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_attachment_scope_check" CHECK (
    ("application_id" IS NOT NULL AND "inquiry_chat_id" IS NULL AND "inquiry_message_id" IS NULL) OR
    ("inquiry_chat_id" IS NOT NULL AND "application_id" IS NULL AND "application_message_id" IS NULL)
  ),
  FOREIGN KEY ("application_id", "application_message_id") REFERENCES "application_messages"("application_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("inquiry_chat_id", "inquiry_message_id") REFERENCES "project_inquiry_messages"("inquiry_chat_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "chat_attachments_uploader_id_created_at_idx" ON "chat_attachments"("uploader_id", "created_at");
CREATE INDEX "chat_attachments_application_id_application_message_id_idx" ON "chat_attachments"("application_id", "application_message_id");
CREATE INDEX "chat_attachments_inquiry_chat_id_inquiry_message_id_idx" ON "chat_attachments"("inquiry_chat_id", "inquiry_message_id");
