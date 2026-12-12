CREATE TABLE "chat_lifecycles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "application_id" UUID,
  "inquiry_chat_id" UUID,
  "closed_at" TIMESTAMP(3),
  "closed_by_id" UUID,
  CONSTRAINT "chat_lifecycles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chat_lifecycles_scope_check" CHECK (num_nonnulls(application_id, inquiry_chat_id) = 1),
  CONSTRAINT "chat_lifecycles_closed_check" CHECK ((closed_at IS NULL) = (closed_by_id IS NULL))
);
CREATE UNIQUE INDEX "chat_lifecycles_application_id_key" ON "chat_lifecycles"("application_id");
CREATE UNIQUE INDEX "chat_lifecycles_inquiry_chat_id_key" ON "chat_lifecycles"("inquiry_chat_id");
ALTER TABLE "chat_lifecycles" ADD CONSTRAINT "chat_lifecycles_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_lifecycles" ADD CONSTRAINT "chat_lifecycles_inquiry_chat_id_fkey"
  FOREIGN KEY ("inquiry_chat_id") REFERENCES "project_inquiry_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "chat_preferences" (
  "lifecycle_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "left_at" TIMESTAMP(3),
  "pinned_at" TIMESTAMP(3),
  CONSTRAINT "chat_preferences_pkey" PRIMARY KEY ("lifecycle_id", "user_id"),
  CONSTRAINT "chat_preferences_left_pin_check" CHECK (left_at IS NULL OR pinned_at IS NULL)
);
CREATE INDEX "chat_preferences_user_id_pinned_at_idx" ON "chat_preferences"("user_id", "pinned_at");
ALTER TABLE "chat_preferences" ADD CONSTRAINT "chat_preferences_lifecycle_id_fkey"
  FOREIGN KEY ("lifecycle_id") REFERENCES "chat_lifecycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
