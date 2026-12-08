-- CreateEnum
CREATE TYPE "external_account_provider" AS ENUM ('google');

-- CreateEnum
CREATE TYPE "external_account_status" AS ENUM ('connected', 'expired', 'disconnected');

-- CreateTable
CREATE TABLE "user_external_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "external_account_provider" NOT NULL,
    "provider_user_id" TEXT NOT NULL,
    "status" "external_account_status" NOT NULL DEFAULT 'connected',
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_external_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_external_accounts_status_timestamps_check" CHECK (
        ("status" = 'connected' AND "disconnected_at" IS NULL)
        OR ("status" IN ('expired', 'disconnected') AND "disconnected_at" IS NOT NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "user_external_accounts_provider_provider_user_id_key"
ON "user_external_accounts"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_external_accounts_user_id_provider_key"
ON "user_external_accounts"("user_id", "provider");

-- AddForeignKey
ALTER TABLE "user_external_accounts"
ADD CONSTRAINT "user_external_accounts_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
