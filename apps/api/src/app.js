import express from "express";
import { validateCookieConfiguration } from "./auth/cookies.js";
import { createCsrfProtection } from "./auth/csrf.js";
import { sessionMiddleware } from "./auth/middleware.js";
import { corsAndOrigin } from "./auth/origin.js";
import { createAuthRouter } from "./auth/routes.js";
import { sendError } from "./http/errors.js";
import { createProjectsRouter } from "./projects/routes.js";
import { searchTechStacks } from "./tech-stacks/search.js";
import { createUsersRouter } from "./users/routes.js";
import { parseTrustProxy } from "./config.js";

export function createApp({ prisma, storage }) {
  validateCookieConfiguration();
  const csrf = createCsrfProtection();
  const app = express();

  app.disable("x-powered-by");
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) app.set("trust proxy", trustProxy);
  app.use(corsAndOrigin);
  app.use(sessionMiddleware(prisma));

  app.get("/health", (_request, response) => {
    response.json({ status: "ok", service: "p-join-api" });
  });

  app.get("/api/tech-stacks", async (request, response) => {
    try {
      await searchTechStacks(request, response);
    } catch {
      response.status(500).json({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "기술 스택을 조회할 수 없습니다.",
        },
      });
    }
  });

  app.use("/api/auth", createAuthRouter(prisma, csrf));
  app.use("/api/users", createUsersRouter(prisma, storage, csrf.requireCsrf));
  app.use("/api/projects", createProjectsRouter(prisma, csrf.requireCsrf));

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error?.code === "LIMIT_FILE_SIZE") {
      return sendError(response, {
        status: 413,
        code: "FILE_TOO_LARGE",
        message: "이미지 크기는 5MB 이하여야 합니다.",
        field: "image",
      });
    }
    if (error?.name === "MulterError") {
      return sendError(response, {
        status: 400,
        code: "INVALID_FILE",
        message: "이미지 업로드 요청을 확인해 주세요.",
        field: "image",
      });
    }
    if (error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
      return sendError(response, {
        status: 400,
        code: "INVALID_INPUT",
        message: "요청 본문을 확인해 주세요.",
      });
    }
    return sendError(response, error);
  });
  return app;
}
