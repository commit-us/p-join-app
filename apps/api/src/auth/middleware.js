import { clearSessionCookie, parseCookies, SESSION_COOKIE_NAME } from "./cookies.js";
import { loadSession } from "./session.js";

export function sessionMiddleware(prisma) {
  return async (request, response, next) => {
    try {
      const sessionId = parseCookies(request.headers.cookie)[SESSION_COOKIE_NAME];
      if (!sessionId) return next();
      const session = await loadSession(prisma, sessionId);
      if (!session) {
        clearSessionCookie(request, response);
        return next();
      }
      request.auth = {
        sessionId: session.id,
        userId: session.userId,
        user: session.user,
      };
      response.locals.authenticatedUserId = session.userId;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireAuthentication(request, _response, next) {
  if (!request.auth) {
    const error = new Error("로그인이 필요합니다.");
    error.status = 401;
    error.code = "UNAUTHENTICATED";
    return next(error);
  }
  return next();
}
