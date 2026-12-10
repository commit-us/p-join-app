ALTER TABLE "users"
  ALTER COLUMN "nickname" DROP NOT NULL,
  ADD COLUMN "personal_data_purged_at" TIMESTAMP(3);
