CREATE TABLE "schedules" (
  "id" UUID PRIMARY KEY,
  "project_id" UUID NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "created_by" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "title" TEXT,
  "description" TEXT,
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "ends_at" TIMESTAMPTZ(3),
  "timezone" TEXT NOT NULL,
  "platform" TEXT,
  "meeting_url" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "schedules_time_order" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at")
);
CREATE INDEX "schedules_project_id_starts_at_idx" ON "schedules"("project_id", "starts_at");

CREATE TABLE "notifications" (
  "id" UUID PRIMARY KEY,
  "recipient_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "actor_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "type" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" UUID NOT NULL,
  "message" TEXT NOT NULL,
  "target_url" TEXT NOT NULL,
  "dedupe_key" TEXT,
  "read_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "notifications_recipient_id_dedupe_key_key" UNIQUE ("recipient_id", "dedupe_key")
);
CREATE INDEX "notifications_recipient_id_created_at_idx" ON "notifications"("recipient_id", "created_at");
CREATE INDEX "notifications_expires_at_idx" ON "notifications"("expires_at");
