-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "applicant_id" UUID NOT NULL,
    "owner_participant_id" UUID NOT NULL,
    "comment" TEXT NOT NULL,
    "privacy_consent_at" TIMESTAMP(3) NOT NULL,
    "privacy_consent_version" TEXT NOT NULL,
    "status" "application_status" NOT NULL DEFAULT 'pending',
    "handled_by" UUID,
    "handled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "applications_project_id_applicant_id_key" ON "applications"("project_id", "applicant_id");
CREATE INDEX "applications_applicant_id_created_at_idx" ON "applications"("applicant_id", "created_at");
CREATE INDEX "applications_owner_participant_id_created_at_idx" ON "applications"("owner_participant_id", "created_at");
CREATE INDEX "applications_project_id_status_created_at_idx" ON "applications"("project_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "applications" ADD CONSTRAINT "applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "applications" ADD CONSTRAINT "applications_owner_participant_id_fkey" FOREIGN KEY ("owner_participant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "applications" ADD CONSTRAINT "applications_handled_by_fkey" FOREIGN KEY ("handled_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
