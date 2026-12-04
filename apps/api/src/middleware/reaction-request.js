import { corsAndOrigin } from "../auth/origin.js";
import { ApiError } from "../errors.js";

export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function loadSession(request, response, next) {
  return request.app.locals.reactionSession(request, response, next);
}

export const reactionContext = [corsAndOrigin, loadSession];

export function requireCsrf(request, response, next) {
  return request.app.locals.reactionCsrf(request, response, next);
}

export function getPrisma(request) {
  return request.app.locals.prisma;
}

export function validateProjectId(request, _response, next) {
  if (!uuidPattern.test(request.params.projectId)) {
    return next(ApiError.fromCode("INVALID_PROJECT_ID"));
  }

  return next();
}

export async function requireProject(request, _response, next) {
  const prisma = getPrisma(request);
  const project = await prisma.project.findUnique({
    where: { id: request.params.projectId },
    select: { id: true },
  });
  if (!project) return next(ApiError.fromCode("PROJECT_NOT_FOUND"));

  return next();
}
