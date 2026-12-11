export const SESSION_COOKIE_NAME = "pjoin_session";
export const CSRF_COOKIE_NAME = "pjoin_csrf";
export const GOOGLE_OAUTH_COOKIE_PREFIX = "pjoin_google_oauth_";

export function parseCookies(header = "") {
  const cookies = {};
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      // Ignore malformed cookie values instead of failing the entire request.
    }
  }
  return cookies;
}

export function validateCookieConfiguration(env = process.env) {
  const setting = env.COOKIE_SECURE;
  if (setting && setting !== "true" && setting !== "false") {
    throw new Error("COOKIE_SECURE must be true or false");
  }
  if (env.NODE_ENV === "production" && setting === "false") {
    throw new Error("COOKIE_SECURE cannot be false in production");
  }
}

function baseCookieOptions(request) {
  return {
    domain: undefined,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true" || request.secure,
  };
}

export function setSessionCookie(request, response, sessionId, expiresAt) {
  response.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...baseCookieOptions(request),
    expires: expiresAt,
    httpOnly: true,
  });
}

export function clearSessionCookie(request, response) {
  response.clearCookie(SESSION_COOKIE_NAME, {
    ...baseCookieOptions(request),
    httpOnly: true,
  });
}

export function setCsrfCookie(request, response, token) {
  response.cookie(CSRF_COOKIE_NAME, token, {
    ...baseCookieOptions(request),
    httpOnly: false,
  });
}

export function clearCsrfCookie(request, response) {
  response.clearCookie(CSRF_COOKIE_NAME, {
    ...baseCookieOptions(request),
    httpOnly: false,
  });
}

export function googleOauthCookieName(state) {
  return typeof state === "string" && /^[A-Za-z0-9_-]{43}$/.test(state)
    ? `${GOOGLE_OAUTH_COOKIE_PREFIX}${state}`
    : null;
}

export function setGoogleOauthCookie(request, response, state, value) {
  const name = googleOauthCookieName(state);
  if (!name) throw new TypeError("Invalid Google OAuth state");
  response.cookie(name, value, {
    ...baseCookieOptions(request),
    httpOnly: true,
    maxAge: 10 * 60 * 1000,
    path: "/api/auth/google/callback",
  });
}

export function clearGoogleOauthCookie(request, response, state) {
  const name = googleOauthCookieName(state);
  if (!name) return;
  response.clearCookie(name, {
    ...baseCookieOptions(request),
    httpOnly: true,
    path: "/api/auth/google/callback",
  });
}
