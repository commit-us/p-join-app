import { json, Router } from "express";
import { asyncRoute } from "../http/errors.js";
import { clearCsrfCookie, clearSessionCookie, setSessionCookie } from "./cookies.js";
import { requireAuthentication } from "./middleware.js";
import { authenticationResult, login, logout, signup } from "./service.js";

export function createAuthRouter(prisma, { issueCsrfToken, requireCsrf }) {
  const router = Router();

  router.get("/csrf-token", (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: { csrfToken: issueCsrfToken(request, response) } });
  });

  router.post("/signup", requireCsrf, json({ limit: "16kb" }), asyncRoute(async (request, response) => {
    const { user, session } = await signup(prisma, request.body);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.status(201).json({ data: authenticationResult(user) });
  }));

  router.post("/login", requireCsrf, json({ limit: "16kb" }), asyncRoute(async (request, response) => {
    const { user, session } = await login(prisma, request.body);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.json({ data: authenticationResult(user) });
  }));

  router.post("/logout", requireAuthentication, requireCsrf, asyncRoute(async (request, response) => {
    await logout(prisma, request.auth.sessionId);
    clearSessionCookie(request, response);
    clearCsrfCookie(request, response);
    response.status(204).end();
  }));

  router.get("/me", requireAuthentication, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: authenticationResult(request.auth.user) });
  });
  return router;
}
