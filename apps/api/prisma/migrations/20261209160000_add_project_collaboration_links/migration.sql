ALTER TABLE "projects"
  ADD COLUMN "collaboration_links" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT "projects_collaboration_links_array"
    CHECK (jsonb_typeof("collaboration_links") = 'array');
