import { json, Router } from "express";
import multer from "multer";
import { clearCsrfCookie, clearSessionCookie } from "../auth/cookies.js";
import { requireAuthentication } from "../auth/middleware.js";
import { touchSessionAfterCommit } from "../auth/session.js";
import { asyncRoute } from "../http/errors.js";
import { MAX_IMAGE_BYTES } from "../images/process.js";
import {
  changePassword,
  getProfile,
  getPublicProfile,
  profileResult,
  publicProfileResult,
  replaceAvatar,
  updateProfile,
} from "./service.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
});

export function createUsersRouter(prisma, storage, requireCsrf) {
  const router = Router();

  router.get("/me", requireAuthentication, asyncRoute(async (request, response) => {
    const user = await getProfile(prisma, request.auth.userId);
    response.set("Cache-Control", "private, no-store");
    response.json({ data: profileResult(user, storage) });
  }));

  router.patch("/me", requireAuthentication, requireCsrf, json({ limit: "16kb" }), asyncRoute(async (request, response) => {
    const user = await updateProfile(prisma, request.auth.userId, request.body);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data: profileResult(user, storage) });
  }));

  router.patch("/me/password", requireAuthentication, requireCsrf, json({ limit: "16kb" }), asyncRoute(async (request, response) => {
    await changePassword(prisma, request.auth.userId, request.body);
    clearSessionCookie(request, response);
    clearCsrfCookie(request, response);
    response.status(204).end();
  }));

  router.post("/me/avatar", requireAuthentication, requireCsrf, upload.single("image"), asyncRoute(async (request, response) => {
    const data = await replaceAvatar(prisma, storage, request.auth.userId, request.file?.buffer);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data });
  }));

  router.get("/:userId", asyncRoute(async (request, response) => {
    const user = await getPublicProfile(prisma, request.params.userId);
    response.set("Cache-Control", "no-store");
    response.json({ data: publicProfileResult(user, storage) });
  }));
  return router;
}
