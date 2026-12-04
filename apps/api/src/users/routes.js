import { json, Router } from "express";
import multer, { MulterError } from "multer";
import { clearCsrfCookie, clearSessionCookie } from "../auth/cookies.js";
import { requireAuthentication } from "../auth/middleware.js";
import { touchSessionAfterCommit } from "../auth/session.js";
import { ApiError } from "../errors.js";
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

function uploadAvatar(request, response, next) {
  upload.single("image")(request, response, (error) => {
    if (!error) return next();
    if (error instanceof MulterError) return next(error);
    if (/^Multipart: Boundary not found$|^Unexpected end of form$|^Malformed part header$/.test(error.message)) {
      return next(ApiError.fromCode("INVALID_FILE", "이미지 업로드 요청을 확인해 주세요.", { field: "image" }));
    }
    return next(error);
  });
}

export function createUsersRouter(prisma, storage, requireCsrf, context) {
  const router = Router();

  for (const path of ["/me", "/me/password", "/me/avatar", "/:userId"]) router.options(path, context);

  router.get("/me", context, requireAuthentication, async (request, response) => {
    const user = await getProfile(prisma, request.auth.userId);
    response.set("Cache-Control", "private, no-store");
    response.json({ data: profileResult(user, storage) });
  });

  router.patch("/me", context, requireAuthentication, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const user = await updateProfile(prisma, request.auth.userId, request.body);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data: profileResult(user, storage) });
  });

  router.patch("/me/password", context, requireAuthentication, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    await changePassword(prisma, request.auth.userId, request.body);
    clearSessionCookie(request, response);
    clearCsrfCookie(request, response);
    response.status(204).end();
  });

  router.post("/me/avatar", context, requireAuthentication, requireCsrf, uploadAvatar, async (request, response) => {
    const data = await replaceAvatar(prisma, storage, request.auth.userId, request.file?.buffer);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data });
  });

  router.get("/:userId", context, async (request, response) => {
    const user = await getPublicProfile(prisma, request.params.userId);
    response.set("Cache-Control", "no-store");
    response.json({ data: publicProfileResult(user, storage) });
  });
  return router;
}
