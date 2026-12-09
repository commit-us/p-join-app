import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import { ApiError } from "../errors.js";

const AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const JWKS_ENDPOINT = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const OAUTH_MAX_AGE_MS = 10 * 60 * 1000;
let keyCache = { expiresAt: 0, keys: [] };

function configuredRedirectUris(env) {
  return (env.GOOGLE_REDIRECT_URIS || env.GOOGLE_REDIRECT_URI || "")
    .split(",").map((value) => value.trim()).filter(Boolean);
}

function parseConfiguration(env = process.env, { required = true } = {}) {
  const values = {
    clientId: env.GOOGLE_CLIENT_ID?.trim(),
    clientSecret: env.GOOGLE_CLIENT_SECRET?.trim(),
    redirectUris: configuredRedirectUris(env),
  };
  const configured = Boolean(values.clientId || values.clientSecret || values.redirectUris.length);
  if (!configured && !required) return null;
  if (!values.clientId || !values.clientSecret || values.redirectUris.length === 0) {
    throw ApiError.fromCode("SERVICE_UNAVAILABLE", "Google 로그인이 설정되지 않았습니다.");
  }
  const allowedOriginValues = (env.FRONTEND_ORIGINS || "http://localhost:3000")
    .split(",").map((value) => value.trim()).filter(Boolean);
  const allowedOrigins = new Set();
  for (const value of allowedOriginValues) {
    let origin;
    try { origin = new URL(value); } catch { throw new Error("FRONTEND_ORIGINS contains an invalid URL"); }
    if (origin.origin !== value || origin.pathname !== "/" || origin.search || origin.hash) {
      throw new Error("FRONTEND_ORIGINS must contain origins without paths");
    }
    allowedOrigins.add(origin.origin);
  }
  for (const value of values.redirectUris) {
    let uri;
    try { uri = new URL(value); } catch { throw new Error("GOOGLE_REDIRECT_URIS contains an invalid URL"); }
    if (uri.pathname !== "/api/auth/google/callback" || uri.search || uri.hash) {
      throw new Error("Every Google redirect URI must end with /api/auth/google/callback without query or hash");
    }
    if (!allowedOrigins.has(uri.origin)) throw new Error("Every Google redirect URI origin must be allowed");
    if (env.NODE_ENV === "production" && uri.protocol !== "https:") {
      throw new Error("Google redirect URIs must use HTTPS in production");
    }
  }
  return values;
}

export function validateGoogleConfiguration(env = process.env) {
  parseConfiguration(env, { required: env.NODE_ENV === "production" });
}

function requiredConfiguration(env = process.env) {
  return parseConfiguration(env, { required: true });
}

export function requestOrigin(request) {
  return `${request.protocol}://${request.host}`;
}

export function safeFrontendOrigin(origin, env = process.env) {
  const allowed = (env.FRONTEND_ORIGINS || "http://localhost:3000")
    .split(",").map((value) => value.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : allowed[0];
}

export function redirectUriForOrigin(origin, env = process.env) {
  const config = requiredConfiguration(env);
  const candidate = new URL("/api/auth/google/callback", origin).toString();
  if (!config.redirectUris.includes(candidate)) {
    throw ApiError.fromCode("SERVICE_UNAVAILABLE", "현재 주소에서는 Google 로그인을 사용할 수 없습니다.");
  }
  return candidate;
}

function base64urlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeJson(value) {
  try { return JSON.parse(Buffer.from(value, "base64url").toString("utf8")); } catch {
    throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  }
}

function safeReturnTo(value) {
  const fallback = "/dashboard";
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  try {
    const parsed = new URL(value, "http://local.invalid");
    let decoded;
    try { decoded = decodeURIComponent(parsed.pathname); } catch { return fallback; }
    const normalized = decoded === "/" ? decoded : decoded.replace(/\/+$/, "");
    if (parsed.origin !== "http://local.invalid" || decoded.includes("\\") || decoded.startsWith("//") ||
        normalized === "/login" || normalized === "/signup") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch { return fallback; }
}

export function createGoogleAuthorization(returnTo, redirectUri, now = Date.now(), env = process.env) {
  const { clientId, redirectUris } = requiredConfiguration(env);
  if (!redirectUris.includes(redirectUri)) throw ApiError.fromCode("SERVICE_UNAVAILABLE");
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const frontendOrigin = new URL(redirectUri).origin;
  const context = base64urlJson({
    state, nonce, codeVerifier, redirectUri, frontendOrigin, returnTo: safeReturnTo(returnTo), createdAt: now,
  });
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return { context, state, url: url.toString() };
}

export function readGoogleContext(encoded, receivedState, now = Date.now(), env = process.env) {
  const context = decodeJson(encoded);
  const expected = typeof context.state === "string" ? Buffer.from(context.state) : Buffer.alloc(0);
  const received = typeof receivedState === "string" ? Buffer.from(receivedState) : Buffer.alloc(0);
  const stateMatches = expected.length > 0 && expected.length === received.length && timingSafeEqual(expected, received);
  if (!stateMatches || typeof context.nonce !== "string" || typeof context.codeVerifier !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(context.codeVerifier) || !Number.isFinite(context.createdAt) ||
      now - context.createdAt < 0 || now - context.createdAt > OAUTH_MAX_AGE_MS) {
    throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  }
  const config = requiredConfiguration(env);
  let contextOrigin;
  try { contextOrigin = new URL(context.redirectUri).origin; } catch { throw ApiError.fromCode("GOOGLE_AUTH_INVALID"); }
  if (!config.redirectUris.includes(context.redirectUri) || contextOrigin !== context.frontendOrigin) {
    throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  }
  return {
    nonce: context.nonce,
    codeVerifier: context.codeVerifier,
    redirectUri: context.redirectUri,
    frontendOrigin: context.frontendOrigin,
    returnTo: safeReturnTo(context.returnTo),
  };
}

async function responseJson(response, message) {
  if (!response.ok) throw ApiError.fromCode("SERVICE_UNAVAILABLE", message);
  try { return await response.json(); } catch { throw ApiError.fromCode("SERVICE_UNAVAILABLE", message); }
}

async function googleKeys(fetcher, now = Date.now(), force = false) {
  if (!force && keyCache.expiresAt > now && keyCache.keys.length) return keyCache.keys;
  const response = await fetcher(JWKS_ENDPOINT, { signal: AbortSignal.timeout(5000) });
  const payload = await responseJson(response, "Google 인증 키를 확인할 수 없습니다.");
  if (!Array.isArray(payload.keys)) throw ApiError.fromCode("SERVICE_UNAVAILABLE", "Google 인증 키를 확인할 수 없습니다.");
  const maxAge = /max-age=(\d+)/i.exec(response.headers.get("cache-control") || "")?.[1];
  keyCache = { keys: payload.keys, expiresAt: now + Math.min(Number(maxAge || 300), 3600) * 1000 };
  return keyCache.keys;
}

export async function verifyGoogleIdToken(token, nonce, fetcher = fetch, env = process.env, now = Date.now()) {
  const { clientId } = requiredConfiguration(env);
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  const header = decodeJson(parts[0]);
  const claims = decodeJson(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  let keys = await googleKeys(fetcher, now);
  let jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) {
    keys = await googleKeys(fetcher, now, true);
    jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  }
  if (!jwk || !verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`),
    createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"))) {
    throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const audienceValid = audience.length === 1 && audience[0] === clientId;
  const authorizedPartyValid = claims.azp === undefined || claims.azp === clientId;
  if (!ISSUERS.has(claims.iss) || !audienceValid || !authorizedPartyValid || claims.nonce !== nonce ||
      typeof claims.exp !== "number" || claims.exp * 1000 <= now || typeof claims.sub !== "string" ||
      !claims.sub || typeof claims.email !== "string" || claims.email_verified !== true) {
    throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  }
  return { providerUserId: claims.sub, email: claims.email, name: claims.name };
}

export async function exchangeGoogleCode(code, nonce, codeVerifier, redirectUri, fetcher = fetch, env = process.env) {
  const config = requiredConfiguration(env);
  if (typeof code !== "string" || !code || !/^[A-Za-z0-9_-]{43}$/.test(codeVerifier) ||
      !config.redirectUris.includes(redirectUri)) throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  const response = await fetcher(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(5000),
  });
  const payload = await responseJson(response, "Google 인증을 완료할 수 없습니다.");
  return verifyGoogleIdToken(payload.id_token, nonce, fetcher, env);
}

export function frontendUrl(pathname, params = {}, origin = "http://localhost:3000") {
  const url = new URL(pathname, origin);
  if (url.origin !== new URL(origin).origin) throw ApiError.fromCode("GOOGLE_AUTH_INVALID");
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.toString();
}
