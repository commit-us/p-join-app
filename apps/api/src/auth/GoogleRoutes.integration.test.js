import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import request from "supertest";
import { createApp } from "../app.js";
import { MemoryObjectStorage } from "../storage/memory.js";

const ORIGIN = "http://localhost:3000";
const REDIRECT_URI = `${ORIGIN}/api/auth/google/callback`;

function cookiePair(setCookies, namePrefix) {
  return setCookies.find((value) => value.startsWith(namePrefix)).split(";", 1)[0];
}

function idToken(privateKey, kid, nonce) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid, typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: "https://accounts.google.com",
    aud: "client-id.apps.googleusercontent.com",
    exp: Math.floor(Date.now() / 1000) + 300,
    sub: "google-user-123",
    email: "tester@example.com",
    email_verified: true,
    name: "테스터",
    nonce,
  })).toString("base64url");
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

test("Google routes isolate tabs, handle cancellation, and issue an authenticated session", async (context) => {
  const env = {
    FRONTEND_ORIGINS: ORIGIN,
    GOOGLE_CLIENT_ID: "client-id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "client-secret",
    GOOGLE_REDIRECT_URIS: REDIRECT_URI,
  };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    process.env[name] = value;
    context.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }

  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    loginId: null,
    nickname: "테스터_123456789abc",
    status: "ACTIVE",
    authVersion: 0,
  };
  let storedSession;
  let sessionLookupFails = false;
  const prisma = {
    userExternalAccount: {
      findUnique: async () => ({ status: "CONNECTED", user }),
    },
    session: {
      findUnique: async () => {
        if (sessionLookupFails) throw new Error("session store unavailable");
        return null;
      },
      create: async ({ data }) => { storedSession = data; return data; },
    },
  };
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });

  const first = await request(app).get("/api/auth/google?returnTo=%2Fproject%2F123")
    .set("Host", "localhost:4000")
    .set("X-Forwarded-Host", "localhost:3000")
    .set("X-Forwarded-Proto", "http");
  const second = await request(app).get("/api/auth/google?returnTo=%2Fdashboard").set("Host", "localhost:3000");
  assert.equal(first.status, 302);
  assert.equal(second.status, 302);
  const firstAuthorization = new URL(first.headers.location);
  assert.equal(firstAuthorization.searchParams.get("redirect_uri"), REDIRECT_URI);
  const secondAuthorization = new URL(second.headers.location);
  const firstState = firstAuthorization.searchParams.get("state");
  const secondState = secondAuthorization.searchParams.get("state");
  assert.notEqual(firstState, secondState);
  const firstCookie = cookiePair(first.headers["set-cookie"], `pjoin_google_oauth_${firstState}=`);
  const secondCookie = cookiePair(second.headers["set-cookie"], `pjoin_google_oauth_${secondState}=`);
  assert.notEqual(firstCookie.split("=", 1)[0], secondCookie.split("=", 1)[0]);
  assert.match(first.headers["set-cookie"][0], /HttpOnly/i);
  assert.match(first.headers["set-cookie"][0], /SameSite=Lax/i);
  assert.match(first.headers["cache-control"], /no-store/i);

  const cancelled = await request(app)
    .get(`/api/auth/google/callback?state=${firstState}&error=access_denied`)
    .set("Host", "localhost:3000")
    .set("Cookie", firstCookie);
  assert.equal(cancelled.status, 302);
  assert.equal(new URL(cancelled.headers.location).searchParams.get("reason"), "google-cancelled");
  assert.match(cancelled.headers["set-cookie"][0], /Expires=Thu, 01 Jan 1970/i);

  sessionLookupFails = true;
  const oldSession = "pjoin_session=00000000-0000-4000-8000-000000000001";
  const startedDuringOutage = await request(app).get("/api/auth/google")
    .set("Host", "localhost:3000").set("Cookie", oldSession);
  assert.equal(new URL(startedDuringOutage.headers.location).host, "accounts.google.com");
  const unavailable = await request(app).get(`/api/auth/google/callback?state=${secondState}&code=unused`)
    .set("Host", "localhost:3000").set("Cookie", `${secondCookie}; ${oldSession}`);
  assert.equal(unavailable.status, 302);
  assert.equal(new URL(unavailable.headers.location).searchParams.get("reason"), "google-failed");
  sessionLookupFails = false;

  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = "route-test-key";
  const token = idToken(privateKey, kid, secondAuthorization.searchParams.get("nonce"));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("/token")) return new Response(JSON.stringify({ id_token: token }), { status: 200 });
    return new Response(JSON.stringify({
      keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "RS256" }],
    }), { status: 200, headers: { "cache-control": "public, max-age=300" } });
  };
  context.after(() => { globalThis.fetch = originalFetch; });

  const callback = await request(app)
    .get(`/api/auth/google/callback?state=${secondState}&code=authorization-code`)
    .set("Host", "localhost:3000")
    .set("Cookie", secondCookie);
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.location, `${ORIGIN}/dashboard?pjoinGoogleSignedIn=1`);
  assert.equal(storedSession.userId, user.id);
  assert(callback.headers["set-cookie"].some((value) => value.startsWith("pjoin_session=") && /HttpOnly/i.test(value)));
  assert(callback.headers["set-cookie"].some((value) => value.startsWith("pjoin_csrf=") && !/HttpOnly/i.test(value)));
});
