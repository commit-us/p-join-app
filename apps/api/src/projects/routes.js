import { json, Router } from "express";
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

export const projectsRouter = Router();

function sendError(response, code) {
  const [status, message] = ERRORS[code];
  response.status(status).json({ error: { code, message } });
}

function projectRoute(operation, status = 200) {
  return async (request, response) => {
    // The shared authentication middleware will populate this server-side value.
    const actorId = response.locals.authenticatedUserId;
    if (!actorId) return sendError(response, "UNAUTHENTICATED");

    const { prisma } = await import("../db/client.js");
    const data = await operation(prisma, actorId, request);
    if (status === 204) return response.status(status).end();
    return response.status(status).json({ data });
  };
}

projectsRouter.get("/me", projectRoute(
  (prisma, actorId, request) => listOwnedProjects(prisma, actorId, request.query),
));

projectsRouter.post("/", json(), projectRoute(
  (prisma, actorId, request) => createOwnedProject(prisma, actorId, request.body),
  201,
));

projectsRouter.patch("/:projectId", json(), projectRoute(
  (prisma, actorId, request) => updateOwnedProject(prisma, actorId, request.params.projectId, request.body),
));

projectsRouter.patch("/:projectId/status", json(), projectRoute(
  (prisma, actorId, request) => changeOwnedProjectStatus(prisma, actorId, request.params.projectId, request.body),
));

projectsRouter.delete("/:projectId", projectRoute(
  (prisma, actorId, request) => deleteOwnedProject(prisma, actorId, request.params.projectId),
  204,
));

projectsRouter.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === "entity.parse.failed") return sendError(response, "INVALID_PROJECT_INPUT");
  if (error.type === "entity.too.large") {
    return response.status(413).json({
      error: { code: "INVALID_PROJECT_INPUT", message: "프로젝트 요청이 너무 큽니다." },
    });
  }
  const code = Object.hasOwn(ERRORS, error.code) ? error.code : "INTERNAL_SERVER_ERROR";
  return sendError(response, code);
});
