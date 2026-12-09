import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  createGoogleAuthorization,
  exchangeGoogleCode,
  readGoogleContext,
  redirectUriForOrigin,
  validateGoogleConfiguration,
  verifyGoogleIdToken,
} from "./Google.js";

const redirectUri = "http://localhost:3000/api/auth/google/callback";
const env = {
  GOOGLE_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "client-secret",
  GOOGLE_REDIRECT_URIS: redirectUri,
  FRONTEND_ORIGINS: "http://localhost:3000",
};

function jwt(privateKey, kid, claims) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid, typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

test("validates production configuration and registered callback origins", () => {
  assert.throws(() => validateGoogleConfiguration({ NODE_ENV: "production" }), { code: "SERVICE_UNAVAILABLE" });
  const multiple = {
    ...env,
    FRONTEND_ORIGINS: "http://localhost:3000,http://localhost:3001",
    GOOGLE_REDIRECT_URIS: `${redirectUri},http://localhost:3001/api/auth/google/callback`,
  };
  assert.equal(redirectUriForOrigin("http://localhost:3001", multiple),
    "http://localhost:3001/api/auth/google/callback");
  assert.throws(() => redirectUriForOrigin("http://localhost:3002", multiple), { code: "SERVICE_UNAVAILABLE" });
});

test("creates a PKCE authorization request and preserves only a safe destination", () => {
  const authorization = createGoogleAuthorization("/project/123?tab=issues#open", redirectUri, 1000, env);
  const url = new URL(authorization.url);
  const context = readGoogleContext(authorization.context, url.searchParams.get("state"), 2000, env);
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"),
    createHash("sha256").update(context.codeVerifier).digest("base64url"));
  assert.equal(context.returnTo, "/project/123?tab=issues#open");

  const unsafe = createGoogleAuthorization("//evil.example/steal", redirectUri, 1000, env);
  assert.equal(readGoogleContext(
    unsafe.context, new URL(unsafe.url).searchParams.get("state"), 2000, env,
  ).returnTo, "/dashboard");
});

test("rejects mismatched and expired OAuth contexts", () => {
  const authorization = createGoogleAuthorization("/dashboard", redirectUri, 1000, env);
  const state = new URL(authorization.url).searchParams.get("state");
  assert.throws(() => readGoogleContext(authorization.context, `${state}x`, 2000, env), {
    code: "GOOGLE_AUTH_INVALID",
  });
  assert.throws(() => readGoogleContext(authorization.context, state, 10 * 60 * 1000 + 1001, env), {
    code: "GOOGLE_AUTH_INVALID",
  });
});

test("exchanges a code, verifies ID token claims, and refreshes an unknown signing key", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = "test-key";
  const now = Date.now();
  const claims = {
    iss: "https://accounts.google.com",
    aud: env.GOOGLE_CLIENT_ID,
    exp: Math.floor(now / 1000) + 300,
    sub: "google-user-123",
    email: "tester@example.com",
    email_verified: true,
    name: "테스터",
    nonce: "expected-nonce",
  };
  const token = jwt(privateKey, kid, claims);
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("/token")) return new Response(JSON.stringify({ id_token: token }), { status: 200 });
    return new Response(JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "RS256" }] }), {
      status: 200,
      headers: { "cache-control": "public, max-age=300" },
    });
  };
  const verifier = "a".repeat(43);
  const identity = await exchangeGoogleCode(
    "authorization-code", "expected-nonce", verifier, redirectUri, fetcher, env,
  );
  assert.deepEqual(identity, {
    providerUserId: "google-user-123",
    email: "tester@example.com",
    name: "테스터",
  });
  assert.equal(calls[0].options.body.get("code_verifier"), verifier);
  await assert.rejects(() => verifyGoogleIdToken(token, "different-nonce", fetcher, env, now), {
    code: "GOOGLE_AUTH_INVALID",
  });

  const otherClient = "other-client.apps.googleusercontent.com";
  const wrongParty = jwt(privateKey, kid, { ...claims, azp: otherClient });
  await assert.rejects(() => verifyGoogleIdToken(wrongParty, claims.nonce, fetcher, env, now), {
    code: "GOOGLE_AUTH_INVALID",
  });
  const extraAudience = jwt(privateKey, kid, {
    ...claims,
    aud: [env.GOOGLE_CLIENT_ID, otherClient],
    azp: env.GOOGLE_CLIENT_ID,
  });
  await assert.rejects(() => verifyGoogleIdToken(extraAudience, claims.nonce, fetcher, env, now), {
    code: "GOOGLE_AUTH_INVALID",
  });
  const matchingParty = jwt(privateKey, kid, { ...claims, azp: env.GOOGLE_CLIENT_ID });
  assert.deepEqual(await verifyGoogleIdToken(matchingParty, claims.nonce, fetcher, env, now), identity);

  const rotated = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rotatedKid = "rotated-key";
  const rotatedToken = jwt(rotated.privateKey, rotatedKid, {
    iss: "https://accounts.google.com",
    aud: env.GOOGLE_CLIENT_ID,
    exp: Math.floor(now / 1000) + 300,
    sub: "google-user-456",
    email: "rotated@example.com",
    email_verified: true,
    nonce: "rotated-nonce",
  });
  let refreshes = 0;
  const rotatedFetcher = async () => {
    refreshes += 1;
    return new Response(JSON.stringify({
      keys: [{ ...rotated.publicKey.export({ format: "jwk" }), kid: rotatedKid, alg: "RS256" }],
    }), { status: 200, headers: { "cache-control": "public, max-age=300" } });
  };
  assert.equal((await verifyGoogleIdToken(
    rotatedToken, "rotated-nonce", rotatedFetcher, env, now,
  )).providerUserId, "google-user-456");
  assert.equal(refreshes, 1);
});
