import express from "express";
import bookmarksRouter from "./modules/bookmarks/router.js";
import likesRouter from "./modules/likes/router.js";
import projectMyStateRouter from "./modules/projects/my-state-router.js";
import { MulterError } from "multer";
import { validateCookieConfiguration } from "./auth/cookies.js";
import { createCsrfProtection } from "./auth/csrf.js";
import { sessionMiddleware } from "./auth/middleware.js";
import { corsAndOrigin } from "./auth/origin.js";
import { createAuthRouter } from "./auth/routes.js";
import { ApiError } from "./errors.js";
import { createGitHubClient } from "./github/client.js";
import { createGitHubRouter } from "./github/routes.js";
import { errorHandler } from "./middleware/error-handler.js";
import { createParticipatingProjectsRouter, createProjectsRouter } from "./projects/routes.js";
import { searchTechStacks } from "./tech-stacks/search.js";
import { createUsersRouter } from "./users/routes.js";
import { parseTrustProxy } from "./config.js";
import { touchSessionAfterCommit } from "./auth/session.js";
import { createChatRouter } from "./modules/chat/router.js";
import { createChatService } from "./modules/chat/service.js";
import { createChatRepository } from "./modules/chat/repository.js";
import { createChatEventBus } from "./modules/chat/events.js";
import { appendChatEvent } from "./modules/chat/outbox.js";
import { createApplicationsRouter } from "./modules/applications/router.js";
import { createNotificationsRouter } from "./modules/notifications/router.js";

export function createApp({ prisma, storage, publicUploads, github = createGitHubClient(), applicationChatService, applicationPolicy }) {
  validateCookieConfiguration();
  const csrf = createCsrfProtection();
  const app = express();
  const chatEventBus = createChatEventBus();
  app.locals.chatEventBus = chatEventBus;

  app.disable("x-powered-by");
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) app.set("trust proxy", trustProxy);
  else if (process.env.NODE_ENV !== "production") app.set("trust proxy", "loopback");
  if (publicUploads) app.use(publicUploads);
  const readSession = sessionMiddleware(prisma);
  const context = [corsAndOrigin, readSession];
  app.locals.prisma = prisma;
  app.locals.reactionSession = readSession;
  app.locals.reactionCsrf = csrf.requireCsrf;

  app.options("/health", context);
  app.get("/health", context, (_request, response) => {
    response.json({ status: "ok", service: "p-join-api" });
  });

  app.options("/api/tech-stacks", context);
  app.get("/api/tech-stacks", context, searchTechStacks);

  app.use("/api/auth", createAuthRouter(prisma, csrf, context, storage));
  app.use("/api/users/me/github", createGitHubRouter(prisma, github, csrf.requireCsrf, context));
  app.use("/api/users", createUsersRouter(prisma, storage, csrf.requireCsrf, context));
  app.use("/api/projects", createProjectsRouter(prisma, csrf.requireCsrf, context, storage));
  app.use("/api/me/projects", createParticipatingProjectsRouter(prisma, context));
  app.use("/api/notifications", createNotificationsRouter(prisma, csrf.requireCsrf, context));
  app.use("/api", createApplicationsRouter(prisma, csrf.requireCsrf, context, applicationPolicy, storage));
  app.use("/api", createChatRouter({
    service: applicationChatService ?? createChatService(createChatRepository(prisma, {
      avatarUrl: (key) => storage.publicUrl(key),
      appendEvent: process.env.CHAT_EVENT_TRANSPORT === "kafka" ? appendChatEvent : undefined,
    })),
    context,
    requireCsrf: csrf.requireCsrf,
    eventBus: chatEventBus,
    publishMessagesLocally: process.env.CHAT_EVENT_TRANSPORT !== "kafka",
    afterMutation: (sessionId) => touchSessionAfterCommit(prisma, sessionId),
  }));

  app.use("/api/projects", projectMyStateRouter);
  app.use("/api", bookmarksRouter, likesRouter);

  app.use("/api", (_request, _response, next) => {
    next(ApiError.fromCode("NOT_FOUND"));
  });

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      return next(ApiError.fromCode(tooLarge ? "FILE_TOO_LARGE" : "INVALID_FILE",
        tooLarge ? "이미지 크기는 5MB 이하여야 합니다." : "이미지 업로드 요청을 확인해 주세요.",
        { field: "image" }));
    }
    if (error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
      return next(ApiError.fromCode("INVALID_INPUT", "요청 본문을 확인해 주세요."));
    }
    return next(error);
  });
  app.use(errorHandler);
  return app;
}
