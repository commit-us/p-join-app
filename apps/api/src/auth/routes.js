import { json, Router } from "express";
import { clearCsrfCookie, clearSessionCookie, setSessionCookie } from "./cookies.js";
import { requireAuthentication } from "./middleware.js";
import { authenticationResult, login, logout, signup } from "./service.js";

export function createAuthRouter(prisma, { getCsrfToken, issueCsrfToken, requireCsrf }, context) {
  const router = Router();

  for (const path of ["/csrf-token", "/signup", "/login", "/logout", "/me"]) {
    router.options(path, context);
  }

  router.get("/csrf-token", context, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: { csrfToken: getCsrfToken(request, response) } });
  });

  router.post("/signup", context, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const { user, session } = await signup(prisma, request.body, request.auth?.sessionId);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.status(201).json({ data: authenticationResult(user) });
  });

  router.post("/login", context, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const { user, session } = await login(prisma, request.body, request.auth?.sessionId);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.json({ data: authenticationResult(user) });
  });

  router.post("/logout", context, requireAuthentication, requireCsrf, async (request, response) => {
    await logout(prisma, request.auth.sessionId);
    clearSessionCookie(request, response);
    clearCsrfCookie(request, response);
    response.status(204).end();
  });

  router.get("/me", context, requireAuthentication, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: authenticationResult(request.auth.user) });
  });
  return router;
}
