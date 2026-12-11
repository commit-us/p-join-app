import { json, Router } from "express";
import { GOOGLE_SESSION_CHANGE_PARAM } from "@pjoin/auth-contract";
import {
  clearGoogleOauthCookie, googleOauthCookieName,
  parseCookies, SESSION_COOKIE_NAME, setGoogleOauthCookie, setSessionCookie,
} from "./cookies.js";
import { requireAuthentication } from "./middleware.js";
import {
  createGoogleAuthorization, exchangeGoogleCode, frontendUrl, readGoogleContext,
  redirectUriForOrigin, requestOrigin, safeFrontendOrigin, safeReturnTo,
} from "./Google.js";
import { authenticationResult, googleLogin, login, logout, signup } from "./service.js";
import { loadSession } from "./session.js";

import { withdrawalBlockers, withdraw } from "./withdrawal.js";

export function createAuthRouter(prisma, { getCsrfToken, issueCsrfToken, requireCsrf }, context, storage) {
  const router = Router();
  const [checkOrigin] = context;

  for (const path of ["/csrf-token", "/signup", "/login", "/logout", "/withdrawal", "/me", "/google", "/google/callback"]) {
    router.options(path, context);
  }

  router.get("/csrf-token", context, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: { csrfToken: getCsrfToken(request, response) } });
  });

  router.get("/google", checkOrigin, (request, response) => {
    const requestedOrigin = requestOrigin(request);
    const responseOrigin = safeFrontendOrigin(requestedOrigin);
    response.set("Cache-Control", "private, no-store");
    try {
      const redirectUri = redirectUriForOrigin(requestedOrigin);
      const authorization = createGoogleAuthorization(request.query.returnTo, redirectUri);
      setGoogleOauthCookie(request, response, authorization.state, authorization.context);
      response.redirect(302, authorization.url);
    } catch (error) {
      console.error("Google 로그인 시작 실패", { code: error?.code || "INTERNAL_SERVER_ERROR", stage: "start" });
      response.redirect(302, frontendUrl("/login", {
        reason: "google-unavailable",
        returnTo: safeReturnTo(request.query.returnTo),
      }, responseOrigin));
    }
  });

  router.get("/google/callback", checkOrigin, async (request, response) => {
    response.set("Cache-Control", "private, no-store");
    const state = typeof request.query.state === "string" ? request.query.state : "";
    const cookieName = googleOauthCookieName(state);
    const cookies = parseCookies(request.get("cookie"));
    const contextCookie = cookieName ? cookies[cookieName] : undefined;
    clearGoogleOauthCookie(request, response, state);
    let returnTo = "/dashboard";
    let frontendOrigin = safeFrontendOrigin(requestOrigin(request));
    let stage = "context";
    try {
      const oauthContext = readGoogleContext(contextCookie, request.query.state);
      returnTo = oauthContext.returnTo;
      frontendOrigin = oauthContext.frontendOrigin;
      if (request.query.error) {
        return response.redirect(302, frontendUrl("/login", {
          reason: request.query.error === "access_denied" ? "google-cancelled" : "google-failed",
          returnTo,
        }, frontendOrigin));
      }
      stage = "session-lookup";
      const previousSession = await loadSession(prisma, cookies[SESSION_COOKIE_NAME]);
      stage = "token-exchange";
      const identity = await exchangeGoogleCode(
        request.query.code, oauthContext.nonce, oauthContext.codeVerifier, oauthContext.redirectUri,
      );
      stage = "account-session";
      const { session } = await googleLogin(prisma, identity, previousSession?.id);
      setSessionCookie(request, response, session.id, session.expiresAt);
      issueCsrfToken(request, response, session.id);
      return response.redirect(302, frontendUrl(returnTo, { [GOOGLE_SESSION_CHANGE_PARAM]: "1" }, frontendOrigin));
    } catch (error) {
      const reasons = {
        GOOGLE_AUTH_INVALID: "google-invalid",
        GOOGLE_ACCOUNT_CONFLICT: "google-conflict",
        GOOGLE_ACCOUNT_WITHDRAWN: "google-withdrawn",
        GOOGLE_ACCOUNT_UNAVAILABLE: "google-account-unavailable",
      };
      console.error("Google 로그인 콜백 실패", {
        code: error?.code || "INTERNAL_SERVER_ERROR",
        stage,
      });
      return response.redirect(302, frontendUrl("/login", {
        reason: reasons[error?.code] || "google-failed",
        returnTo,
      }, frontendOrigin));
    }
  });

  router.post("/signup", context, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const { user, session } = await signup(prisma, request.body, request.auth?.sessionId);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.status(201).json({ data: authenticationResult(user, storage) });
  });

  router.post("/login", context, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const { user, session } = await login(prisma, request.body, request.auth?.sessionId);
    setSessionCookie(request, response, session.id, session.expiresAt);
    issueCsrfToken(request, response, session.id);
    response.json({ data: authenticationResult(user, storage) });
  });

  router.post("/logout", context, requireAuthentication, requireCsrf, async (request, response) => {
    await logout(prisma, request.auth.sessionId);
    // A delayed response could clear cookies issued by a newer login in another tab.
    response.status(204).end();
  });

  router.get("/withdrawal", context, requireAuthentication, async (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: { blockers: await withdrawalBlockers(prisma, request.auth.userId) } });
  });

  router.post("/withdrawal", context, requireAuthentication, requireCsrf, json({ limit: "16kb" }), async (request, response) => {
    const blockers = await withdraw(prisma, request.auth.userId, request.body?.deleteProjectIds);
    if (blockers.length) {
      return response.status(409).json({
        error: { code: "WITHDRAWAL_BLOCKED", message: "프로젝트 관계를 먼저 정리해 주세요." },
        data: { blockers },
      });
    }
    response.status(204).end();
  });

  router.get("/me", context, requireAuthentication, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    response.json({ data: authenticationResult(request.auth.user, storage) });
  });
  return router;
}
