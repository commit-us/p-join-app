import { json, Router } from "express";
import { requireAuthentication } from "../auth/middleware.js";
import { touchSessionAfterCommit } from "../auth/session.js";
import {
  beginGitHubAuthorization, disconnectGitHub, finishGitHubAuthorization, githubAccountRedirect,
} from "./oauth.js";
import { githubSettings, listGitHubRepositories, saveFeaturedRepositories } from "./repositories.js";

export function createGitHubRouter(prisma, github, requireCsrf, context) {
  const router = Router();
  for (const path of ["/", "/connect", "/callback", "/repositories", "/featured-repositories"]) {
    router.options(path, context);
  }
  router.use(...context, (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  });

  router.get("/callback", async (request, response) => {
    let result;
    try {
      result = await finishGitHubAuthorization(prisma, github, request.auth, request.query);
      if (result === "connected") await touchSessionAfterCommit(prisma, request.auth.sessionId);
    } catch (error) {
      result = error.code === "GITHUB_ACCOUNT_CONFLICT" ? "conflict" : "failed";
      if (result === "failed") {
        console.error("GitHub 계정 연결 실패", {
          code: error.code,
          stage: error.githubStage ?? "callback",
          providerCode: error.githubProviderCode,
        });
      }
    }
    response.redirect(303, githubAccountRedirect(result));
  });

  router.use(requireAuthentication);
  router.get("/", async (request, response) => {
    response.json({ data: await githubSettings(prisma, request.auth.userId) });
  });
  router.post("/connect", requireCsrf, async (request, response) => {
    const data = await beginGitHubAuthorization(prisma, request.auth, request.get("origin"));
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data });
  });
  router.delete("/", requireCsrf, async (request, response) => {
    await disconnectGitHub(prisma, request.auth);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.status(204).end();
  });
  router.get("/repositories", async (request, response) => {
    response.json({ data: await listGitHubRepositories(prisma, github, request.auth.userId, request.query.page) });
  });
  router.put("/featured-repositories", requireCsrf, json({ limit: "4kb" }), async (request, response) => {
    const data = await saveFeaturedRepositories(prisma, github, request.auth, request.body?.repositoryIds);
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data });
  });

  return router;
}
