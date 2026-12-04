import { Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import {
  reactionContext,
  requireCsrf,
  requireProject,
  validateProjectId,
} from "../../middleware/reaction-request.js";
import { register, remove } from "./controller.js";

const router = Router();

router.options("/projects/:projectId/like", reactionContext);

router.put(
  "/projects/:projectId/like",
  reactionContext,
  requireAuthentication,
  validateProjectId,
  requireCsrf,
  requireProject,
  register,
);

router.delete(
  "/projects/:projectId/like",
  reactionContext,
  requireAuthentication,
  validateProjectId,
  requireCsrf,
  requireProject,
  remove,
);

export default router;
