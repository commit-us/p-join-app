ALTER TABLE "projects"
  ADD COLUMN "recruitment_target" INTEGER,
  ADD CONSTRAINT "projects_recruitment_target_nonnegative" CHECK ("recruitment_target" >= 0);
