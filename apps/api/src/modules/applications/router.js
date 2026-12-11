import { json, Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import { touchSessionAfterCommit } from "../../auth/session.js";
import { createApplication } from "./service.js";
import { readRecruitmentState } from "./recruitment.js";

export function createApplicationsRouter(prisma, requireCsrf, context, policy) {
  const router = Router();
  const path = "/projects/:projectId/applications";
  router.options(path, context);
  router.post(path, context, requireAuthentication, requireCsrf, json(), async (req, res) => {
    const data = await createApplication(prisma, req.auth.userId, req.params.projectId, req.body,
      { readRecruitmentState, ...policy });
    await touchSessionAfterCommit(prisma, req.auth.sessionId);
    res.set("Cache-Control", "private, no-store").status(201).json({ data });
  });
  return router;
}
