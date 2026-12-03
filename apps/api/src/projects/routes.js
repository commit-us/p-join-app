import { json, Router } from "express";
import { requireAuthentication } from "../auth/middleware.js";
import { touchSessionAfterCommit } from "../auth/session.js";
import { AppError } from "../http/errors.js";
import {
  changeOwnedProjectStatus,
  createOwnedProject,
  deleteOwnedProject,
  listOwnedProjects,
  updateOwnedProject,
} from "./service.js";

const ERRORS = {
  UNAUTHENTICATED: [401, "로그인이 필요합니다."],
  FORBIDDEN: [403, "프로젝트를 관리할 권한이 없습니다."],
  PROJECT_NOT_FOUND: [404, "프로젝트를 찾을 수 없습니다."],
  INVALID_PROJECT_ID: [400, "프로젝트 ID 형식이 올바르지 않습니다."],
  INVALID_PROJECT_INPUT: [400, "프로젝트 입력 항목을 확인해 주세요."],
  INVALID_TECH_STACK: [400, "선택한 기술 스택을 확인해 주세요."],
  INVALID_PAGINATION: [400, "프로젝트 목록 조회 조건을 확인해 주세요."],
  INVALID_STATUS: [400, "프로젝트 상태값을 확인해 주세요."],
  INVALID_STATUS_TRANSITION: [409, "현재 상태에서는 요청한 상태로 변경할 수 없습니다."],
  DELETE_CONFLICT: [409, "현재 프로젝트를 삭제할 수 없습니다."],
  INTERNAL_SERVER_ERROR: [500, "프로젝트 요청을 처리할 수 없습니다."],
};

function sendError(response, code) {
  const [status, message] = ERRORS[code];
  response.status(status).json({ error: { code, message } });
}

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

export function createProjectsRouter(prisma, requireCsrf) {
  const router = Router();
  router.get("/me", requireAuthentication, projectRoute(prisma,
    (db, actorId, request) => listOwnedProjects(db, actorId, request.query),
  ));

  router.post("/", requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => createOwnedProject(db, actorId, request.body),
    201,
  ));

  router.patch("/:projectId", requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => updateOwnedProject(db, actorId, request.params.projectId, request.body),
  ));

  router.patch("/:projectId/status", requireAuthentication, requireCsrf, json(), projectRoute(prisma,
    (db, actorId, request) => changeOwnedProjectStatus(db, actorId, request.params.projectId, request.body),
  ));

  router.delete("/:projectId", requireAuthentication, requireCsrf, projectRoute(prisma,
    (db, actorId, request) => deleteOwnedProject(db, actorId, request.params.projectId),
    204,
  ));

  router.use((error, _request, response, next) => {
    if (response.headersSent || error instanceof AppError) return next(error);
    if (error.type === "entity.parse.failed") return sendError(response, "INVALID_PROJECT_INPUT");
    if (error.type === "entity.too.large") {
      return response.status(413).json({
        error: { code: "INVALID_PROJECT_INPUT", message: "프로젝트 요청이 너무 큽니다." },
      });
    }
    const code = Object.hasOwn(ERRORS, error.code) ? error.code : "INTERNAL_SERVER_ERROR";
    return sendError(response, code);
  });
  return router;
}
