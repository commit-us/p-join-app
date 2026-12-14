CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "recipient_id" UUID NOT NULL,
    "actor_id" UUID,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "target_url" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notifications_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notifications_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "notifications_event_id_recipient_id_key" ON "notifications"("event_id", "recipient_id");
CREATE INDEX "notifications_recipient_id_read_at_created_at_idx" ON "notifications"("recipient_id", "read_at", "created_at");
CREATE INDEX "notifications_expires_at_idx" ON "notifications"("expires_at");

CREATE TABLE "project_member_removals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "removed_by_id" UUID NOT NULL,
    "removed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_member_removals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_member_removals_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "project_member_removals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "project_member_removals_removed_by_id_fkey" FOREIGN KEY ("removed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "project_member_removals_project_id_removed_at_idx" ON "project_member_removals"("project_id", "removed_at");

INSERT INTO "project_members" ("project_id", "user_id", "joined_at")
SELECT p."id", p."owner_id", p."created_at"
FROM "projects" p
JOIN "users" u ON u."id" = p."owner_id" AND u."status" = 'active'
ON CONFLICT ("project_id", "user_id") DO NOTHING;

UPDATE "projects"
SET "recruitment_closed_at" = "recruitment_manually_closed_at" AT TIME ZONE 'UTC'
WHERE "recruitment_closed_at" IS NULL AND "recruitment_manually_closed_at" IS NOT NULL;
