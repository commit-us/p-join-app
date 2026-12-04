import { Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import {
  reactionContext,
  requireProject,
  validateProjectId,
} from "../../middleware/reaction-request.js";
import * as controller from "./my-state-controller.js";

const router = Router();

router.options("/:projectId/me", reactionContext);
router.get(
  "/:projectId/me",
  reactionContext,
  requireAuthentication,
  validateProjectId,
  requireProject,
  controller.get,
);

export default router;
