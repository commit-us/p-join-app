import { json, Router } from "express";
import { requireAuthentication } from "../auth/middleware.js";
import { touchSessionAfterCommit } from "../auth/session.js";
import { ApiError } from "../errors.js";
import {
  changeOwnedProjectStatus,
  createOwnedProject,
  deleteOwnedProject,
  getProjectOverview,
  getPublicProject,
  listOwnedProjects,
  listParticipatingProjects,
  listProjectMembers,
  listPublicProjects,
  updateOwnedProject,
} from "./service.js";

import { membershipSettings, changeMembership, removeProjectMember } from "./membership.js";
import { closeRecruitment } from "./recruitment.js";
import { getProjectDashboard, getProjectMemberDetail, listProjectActivities, saveWeeklyGoals } from "./dashboard.js";

function projectRoute(prisma, operation, status = 200) {
  return async (request, response) => {
    const data = await operation(prisma, response.locals.authenticatedUserId, request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      await touchSessionAfterCommit(prisma, request.auth.sessionId);
    }
    if (status === 204) return response.status(status).end();
    return response.status(status).json({ data });
  };
}

function privateRead(_request, response, next) {
  response.set("Cache-Control", "private, no-store");
  next();
}

export function createParticipatingProjectsRouter(prisma, context) {
  const router = Router();
  router.options("/", context);
  router.get("/", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => listParticipatingProjects(db, actorId, request.query),
  ));
  return router;
}

export function createProjectsRouter(prisma, requireCsrf, context, storage) {
  const router = Router();
  for (const path of ["/me", "/", "/:projectId", "/:projectId/status", "/:projectId/overview", "/:projectId/members", "/:projectId/membership", "/:projectId/members/me", "/:projectId/owner"]) router.options(path, context);
  const [publicContext] = context;
  router.options("/:projectId/recruitment/close", context);
  router.post("/:projectId/recruitment/close", context, requireAuthentication, requireCsrf, projectRoute(prisma,
    (db, actorId, request) => closeRecruitment(db, actorId, request.params.projectId),
  ));
  router.get("/", context, (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  }, projectRoute(prisma,
    (db, actorId, request) => listPublicProjects(db, request.query, storage, actorId),
  ));
  router.get("/me", context, requireAuthentication, projectRoute(prisma,
    (db, actorId, request) => listOwnedProjects(db, actorId, request.query),
  ));

  router.get("/:projectId/members", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => listProjectMembers(db, actorId, request.params.projectId, request.query, storage),
  ));

  router.get("/:projectId/overview", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => getProjectOverview(db, actorId, request.params.projectId),
  ));

  for (const path of ["/:projectId/dashboard", "/:projectId/activities", "/:projectId/weekly-goals"]) router.options(path, context);
  router.get("/:projectId/dashboard", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => getProjectDashboard(db, actorId, request.params.projectId, storage),
  ));
  router.get("/:projectId/activities", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => listProjectActivities(db, actorId, request.params.projectId, request.query),
  ));
  router.get("/:projectId/members/:userId", context, requireAuthentication, privateRead, projectRoute(prisma,
    (db, actorId, request) => getProjectMemberDetail(db, actorId, request.params.projectId, request.params.userId, request.query, storage),
  ));
  router.put("/:projectId/weekly-goals", context, requireAuthentication, requireCsrf, json(), privateRead, projectRoute(prisma,
    (db, actorId, request) => saveWeeklyGoals(db, actorId, request.params.projectId, request.body),
  ));

  router.get("/:projectId", publicContext, (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  }, projectRoute(prisma,
    (db, _actorId, request) => getPublicProject(db, request.params.projectId, storage),
  ));
  router.post("/", context, requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => createOwnedProject(db, actorId, request.body),
    201,
  ));

  router.patch("/:projectId", context, requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => updateOwnedProject(db, actorId, request.params.projectId, request.body),
  ));

  router.patch("/:projectId/status", context, requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => changeOwnedProjectStatus(db, actorId, request.params.projectId, request.body),
  ));

  router.delete("/:projectId", context, requireAuthentication, requireCsrf, projectRoute(prisma,
    (db, actorId, request) => deleteOwnedProject(db, actorId, request.params.projectId),
    204,
  ));

  router.get("/:projectId/membership", context, requireAuthentication, (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  }, projectRoute(prisma,
    (db, actorId, request) => membershipSettings(db, actorId, request.params.projectId),
  ));

  router.delete("/:projectId/members/me", context, requireAuthentication, requireCsrf, projectRoute(prisma,
    (db, actorId, request) => changeMembership(db, actorId, request.params.projectId, { action: "leave" }),
    204,
  ));
  router.options("/:projectId/members/:userId", context);
  router.delete("/:projectId/members/:userId", context, requireAuthentication, requireCsrf, projectRoute(prisma,
    (db, actorId, request) => removeProjectMember(db, actorId, request.params.projectId, request.params.userId),
    204,
  ));

  router.put("/:projectId/owner", context, requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => changeMembership(db, actorId, request.params.projectId, {
      action: "transfer", newOwnerId: request.body?.newOwnerId,
    }),
  ));

  router.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error.type === "entity.parse.failed") return next(ApiError.fromCode("INVALID_PROJECT_INPUT"));
    if (error.type === "entity.too.large") {
      return next(new ApiError(413, "INVALID_PROJECT_INPUT", "프로젝트 요청이 너무 큽니다."));
    }
    return next(error);
  });
  return router;
}
