ALTER TABLE "projects"
    DROP COLUMN "recruitment_start_date",
    ADD COLUMN "project_start_date" DATE,
    ADD COLUMN "project_end_date" DATE;
