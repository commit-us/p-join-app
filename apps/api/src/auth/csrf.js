import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../errors.js";
import { CSRF_COOKIE_NAME, parseCookies, setCsrfCookie } from "./cookies.js";

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/;
const EXAMPLE_SECRETS = new Set([
  "replace-with-at-least-32-random-bytes",
  "pjoin-local-csrf-secret-change-me",
]);

export function createCsrfProtection(env = process.env) {
  const configuredSecret = env.CSRF_SECRET?.trim();
  const needsExplicitSecret = env.NODE_ENV === "production" || env.COOKIE_SECURE === "true";
  if (needsExplicitSecret && (!configuredSecret || Buffer.byteLength(configuredSecret) < 32 ||
      EXAMPLE_SECRETS.has(configuredSecret))) {
    throw new Error("CSRF_SECRET must be a deployment-specific secret of at least 32 bytes");
  }
  const secret = configuredSecret || randomBytes(32);

  function sign(nonce, sessionId) {
    return createHmac("sha256", secret)
      .update(`pjoin-csrf:${sessionId ?? "anonymous"}:${nonce}`)
      .digest("base64url");
  }

  function issueCsrfToken(request, response, sessionId = request.auth?.sessionId) {
    const nonce = randomBytes(24).toString("base64url");
    const token = `${nonce}.${sign(nonce, sessionId)}`;
    setCsrfCookie(request, response, token);
    return token;
  }

  function isValidToken(token, sessionId) {
    if (!token || !TOKEN_FORMAT.test(token)) return false;
    const [nonce, mac] = token.split(".");
    return timingSafeEqual(Buffer.from(mac), Buffer.from(sign(nonce, sessionId)));
  }

  function getCsrfToken(request, response) {
    const cookie = parseCookies(request.headers.cookie)[CSRF_COOKIE_NAME];
    if (isValidToken(cookie, request.auth?.sessionId)) return cookie;
    return issueCsrfToken(request, response);
  }

  function requireCsrf(request, _response, next) {
    const token = request.get("x-csrf-token");
    const cookie = parseCookies(request.headers.cookie)[CSRF_COOKIE_NAME];
    if (token && token === cookie && isValidToken(token, request.auth?.sessionId)) return next();
    throw ApiError.fromCode("INVALID_CSRF_TOKEN");
  }

  return { getCsrfToken, issueCsrfToken, requireCsrf };
}
