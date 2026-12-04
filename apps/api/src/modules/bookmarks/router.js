import { Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import {
  reactionContext,
  requireCsrf,
  requireProject,
  validateProjectId,
} from "../../middleware/reaction-request.js";
import * as controller from "./controller.js";

const router = Router();

router.options("/projects/:projectId/bookmark", reactionContext);
router.options("/me/bookmarks", reactionContext);

router.put(
  "/projects/:projectId/bookmark",
  reactionContext,
  requireAuthentication,
  validateProjectId,
  requireCsrf,
  requireProject,
  controller.register,
);
router.delete(
  "/projects/:projectId/bookmark",
  reactionContext,
  requireAuthentication,
  validateProjectId,
  requireCsrf,
  requireProject,
  controller.remove,
);
router.get("/me/bookmarks", reactionContext, requireAuthentication, controller.list);

export default router;
