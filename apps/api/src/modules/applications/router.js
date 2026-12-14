import { json, Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import { touchSessionAfterCommit } from "../../auth/session.js";
import { createApplication } from "./service.js";
import { readRecruitmentState } from "./recruitment.js";
import { notifyApplicationEvent } from "../notifications/application-events.js";
import {
  applicationDetail, applicationState, bulkRejectApplications, cancelApplication, decideApplication,
  listApplicants, listOwnApplications, listPendingApplicationIds,
} from "./review.js";

export function createApplicationsRouter(prisma, requireCsrf, context, policy, storage) {
  const router = Router();
  const path = "/projects/:projectId/applications";
  const ownPath = "/me/applications";
  const detail = `${path}/:applicationId`;
  for (const endpoint of [path, ownPath, `${path}/mine`, `${path}/pending-ids`, `${path}/bulk-reject`, detail,
    `${detail}/decision`, `${detail}/cancel`]) router.options(endpoint, context);

  const route = (operation, status = 200) => async (req, res) => {
    const data = await operation(req.auth.userId, req.params.projectId, req);
    if (req.method !== "GET" && req.method !== "HEAD") await touchSessionAfterCommit(prisma, req.auth.sessionId);
    res.set("Cache-Control", "private, no-store").status(status).json({ data });
  };
  const read = [...context, requireAuthentication];
  const write = [...read, requireCsrf, json()];
  router.post(path, write, route((actorId, projectId, req) => createApplication(prisma, actorId, projectId,
    req.body, { readRecruitmentState, notify: notifyApplicationEvent, ...policy }), 201));
  router.get(path, read, route((actorId, projectId, req) => listApplicants(prisma, actorId, projectId, req.query, storage)));
  router.get(ownPath, read, route((actorId, _projectId, req) => listOwnApplications(prisma, actorId, req.query)));
  router.get(`${path}/mine`, read, route((actorId, projectId) => applicationState(prisma, actorId, projectId, policy)));
  router.get(`${path}/pending-ids`, read, route((actorId, projectId) => listPendingApplicationIds(prisma, actorId, projectId)));
  router.post(`${path}/bulk-reject`, write, route((actorId, projectId, req) => bulkRejectApplications(prisma, actorId, projectId, req.body)));
  router.get(detail, read, route((actorId, projectId, req) => applicationDetail(prisma, actorId, projectId, req.params.applicationId)));
  router.patch(`${detail}/decision`, write, route((actorId, projectId, req) =>
    decideApplication(prisma, actorId, projectId, req.params.applicationId, req.body)));
  router.patch(`${detail}/cancel`, write, route((actorId, projectId, req) => cancelApplication(prisma, actorId, projectId, req.params.applicationId)));
  return router;
}
