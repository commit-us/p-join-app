-- CreateIndex
CREATE INDEX "likes_project_id_idx" ON "likes"("project_id");

-- CreateIndex
CREATE INDEX "bookmarks_project_id_idx" ON "bookmarks"("project_id");

-- CreateIndex
CREATE INDEX "bookmarks_user_id_created_at_project_id_idx" ON "bookmarks"("user_id", "created_at" DESC, "project_id" DESC);
