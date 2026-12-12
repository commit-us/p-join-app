import { parseCookies, SESSION_COOKIE_NAME } from "./cookies.js";
import { loadSession } from "./session.js";
import { ApiError } from "../errors.js";

export function sessionMiddleware(prisma) {
  return async (request, response, next) => {
    try {
      const sessionId = parseCookies(request.headers.cookie)[SESSION_COOKIE_NAME];
      if (!sessionId) return next();
      const session = await loadSession(prisma, sessionId);
      // A newer login may have replaced this cookie while the request was in flight.
      if (!session) return next();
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
    return next(ApiError.fromCode("UNAUTHENTICATED"));
  }
  return next();
}
