ALTER TYPE "external_account_provider" ADD VALUE 'github';

ALTER TABLE "user_external_accounts" ADD COLUMN "provider_login" TEXT;

CREATE TABLE "github_authorizations" (
    "session_id" UUID NOT NULL,
    "state" TEXT NOT NULL,
    "code_verifier" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "github_authorizations_pkey" PRIMARY KEY ("session_id"),
    CONSTRAINT "github_authorizations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "github_authorizations_state_key" ON "github_authorizations"("state");

CREATE TABLE "github_repositories" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "repository_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT,
    "last_verified_at" TIMESTAMP(3) NOT NULL,
    "next_check_at" TIMESTAMP(3) NOT NULL,
    "unavailable_at" TIMESTAMP(3),
    CONSTRAINT "github_repositories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "github_repositories_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_external_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "github_repositories_position_check" CHECK ("position" BETWEEN 0 AND 2)
);

CREATE UNIQUE INDEX "github_repositories_account_id_repository_id_key" ON "github_repositories"("account_id", "repository_id");
CREATE UNIQUE INDEX "github_repositories_account_id_position_key" ON "github_repositories"("account_id", "position");
CREATE INDEX "github_repositories_unavailable_at_next_check_at_id_idx" ON "github_repositories"("unavailable_at", "next_check_at", "id");
