import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import request from "supertest";
import { createApp } from "./app.js";
import { hashPassword } from "./auth/password.js";
import { calculateSessionExpiresAt, SESSION_IDLE_TIMEOUT_MS } from "./auth/session-policy.js";
import { MemoryObjectStorage } from "./storage/memory.js";

const ORIGIN = "http://localhost:3000";
const SESSION_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "00000000-0000-4000-8000-000000000002";

function cookie(setCookies, name) {
  return setCookies.find((value) => value.startsWith(`${name}=`));
}

function cookiePair(setCookies, name) {
  return cookie(setCookies, name).split(";", 1)[0];
}

function cookieValue(pair) {
  return decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
}

function user(passwordHash) {
  return {
    id: USER_ID,
    loginId: "tester_1",
    email: "tester@example.com",
    nickname: "테스터",
    passwordHash,
    status: "ACTIVE",
    authVersion: 0,
  };
}

test("createApp enforces CSRF and manages login/logout cookies", async () => {
  const password = "correct-password";
  const account = user(await hashPassword(password));
  let storedSession = null;
  let destroyed = false;
  const prisma = {
    user: {
      findUnique: async () => account,
      updateMany: async () => ({ count: 0 }),
    },
    session: {
      findUnique: async ({ where }) => where.id === storedSession?.id
        ? { ...storedSession, user: account } : null,
      create: async ({ data }) => {
        storedSession = data;
        return data;
      },
      deleteMany: async () => { destroyed = true; return { count: 1 }; },
    },
  };
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });

  const rejected = await request(app)
    .post("/api/auth/login")
    .set("Origin", ORIGIN)
    .send({ loginId: "tester_1", password });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.body.error.code, "INVALID_CSRF_TOKEN");

  const csrf = await request(app).get("/api/auth/csrf-token");
  const anonymousCsrfCookie = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");
  const login = await request(app)
    .post("/api/auth/login")
    .set("Origin", ORIGIN)
    .set("Cookie", anonymousCsrfCookie)
    .set("X-CSRF-Token", csrf.body.data.csrfToken)
    .send({ loginId: "TESTER_1", password });
  assert.equal(login.status, 200);
  const loginCookies = login.headers["set-cookie"];
  const sessionCookie = cookie(loginCookies, "pjoin_session");
  const authenticatedCsrfCookie = cookie(loginCookies, "pjoin_csrf");
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /Path=\//i);
  assert.match(sessionCookie, /SameSite=Lax/i);
  assert.doesNotMatch(authenticatedCsrfCookie, /HttpOnly/i);

  const sessionPair = sessionCookie.split(";", 1)[0];
  const csrfPair = authenticatedCsrfCookie.split(";", 1)[0];
  assert.notEqual(cookieValue(csrfPair), csrf.body.data.csrfToken);
  assert.equal(cookieValue(csrfPair).includes(cookieValue(sessionPair)), false);
  const authenticatedCsrf = await request(app).get("/api/auth/csrf-token").set("Cookie", sessionPair);
  const token = authenticatedCsrf.body.data.csrfToken;
  assert.equal(token.includes(cookieValue(sessionPair)), false);
  const refreshedCsrfPair = cookiePair(authenticatedCsrf.headers["set-cookie"], "pjoin_csrf");
  const logout = await request(app)
    .post("/api/auth/logout")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${refreshedCsrfPair}`)
    .set("X-CSRF-Token", token);
  assert.equal(logout.status, 204);
  assert.equal(destroyed, true);
  assert.match(cookie(logout.headers["set-cookie"], "pjoin_session"), /Expires=Thu, 01 Jan 1970/i);
  assert.match(cookie(logout.headers["set-cookie"], "pjoin_csrf"), /Expires=Thu, 01 Jan 1970/i);
});

test("createApp maps Multer size errors to the public image error contract", async () => {
  const now = new Date();
  const account = user("unused-hash");
  const session = {
    id: SESSION_ID,
    userId: USER_ID,
    authVersion: 0,
    loginAt: now,
    lastActivityAt: now,
    expiresAt: calculateSessionExpiresAt(now),
    user: account,
  };
  const prisma = {
    session: { findUnique: async () => session },
  };
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });
  const sessionPair = `pjoin_session=${SESSION_ID}`;
  const csrf = await request(app)
    .get("/api/auth/csrf-token")
    .set("Cookie", sessionPair);
  const csrfPair = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");

  const response = await request(app)
    .post("/api/users/me/avatar")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${csrfPair}`)
    .set("X-CSRF-Token", csrf.body.data.csrfToken)
    .attach("image", Buffer.alloc(5 * 1024 * 1024 + 1), {
      filename: "oversized.png",
      contentType: "image/png",
    });
  assert.equal(response.status, 413);
  assert.deepEqual(response.body, {
    error: {
      code: "FILE_TOO_LARGE",
      message: "이미지 크기는 5MB 이하여야 합니다.",
      field: "image",
    },
  });
});

test("protected mutations distinguish expired sessions, CSRF rejection, and session outages", async () => {
  const now = new Date();
  const session = {
    id: SESSION_ID,
    userId: USER_ID,
    authVersion: 0,
    loginAt: now,
    lastActivityAt: now,
    expiresAt: calculateSessionExpiresAt(now),
    user: user("unused-hash"),
  };
  let storageUnavailable = false;
  const prisma = {
    session: {
      findUnique: async () => {
        if (storageUnavailable) throw new Error("session storage unavailable");
        return session;
      },
    },
  };
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });
  const sessionPair = `pjoin_session=${SESSION_ID}`;
  const csrf = await request(app).get("/api/auth/csrf-token").set("Cookie", sessionPair);
  const csrfPair = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");
  const cookies = `${sessionPair}; ${csrfPair}`;

  const missingCsrf = await request(app).patch(`/api/projects/${USER_ID}`)
    .set("Origin", ORIGIN).set("Cookie", cookies);
  assert.equal(missingCsrf.status, 403);
  assert.equal(missingCsrf.body.error.code, "INVALID_CSRF_TOKEN");

  session.lastActivityAt = new Date(now.getTime() - SESSION_IDLE_TIMEOUT_MS);
  const expired = await request(app).patch("/api/users/me")
    .set("Origin", ORIGIN).set("Cookie", cookies)
    .set("X-CSRF-Token", csrf.body.data.csrfToken).send({ nickname: "새 닉네임" });
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error.code, "UNAUTHENTICATED");

  storageUnavailable = true;
  const unavailable = await request(app).patch("/api/users/me")
    .set("Origin", ORIGIN).set("Cookie", cookies);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(unavailable.headers["set-cookie"], undefined);
});

test("production boot requires secure cookie configuration and a deployment-specific secret", async (context) => {
  for (const name of ["NODE_ENV", "COOKIE_SECURE", "CSRF_SECRET"]) {
    const previous = process.env[name];
    context.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  process.env.NODE_ENV = "production";
  const create = () => createApp({ prisma: {}, storage: new MemoryObjectStorage() });

  process.env.COOKIE_SECURE = "false";
  assert.throws(create, /COOKIE_SECURE/);
  process.env.COOKIE_SECURE = "";
  process.env.CSRF_SECRET = "replace-with-at-least-32-random-bytes";
  assert.throws(create, /CSRF_SECRET/);
  process.env.CSRF_SECRET = randomBytes(32).toString("base64");

  const response = await request(create()).get("/api/auth/csrf-token");
  assert.equal(response.status, 200);
  assert.match(cookie(response.headers["set-cookie"], "pjoin_csrf"), /; Secure(?:;|$)/i);
});

test("PostgreSQL supports field-level signup errors, mixed-case login, and concurrent avatar swaps", {
  skip: !process.env.PJOIN_TEST_DATABASE_URL && "Set PJOIN_TEST_DATABASE_URL to a migrated test database",
}, async (context) => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }),
  });
  const tag = randomBytes(6).toString("hex");
  const original = {
    loginId: `t_${tag}`, email: `${tag}@example.test`,
    nickname: `Test${tag}`, password: "database-test-password",
  };
  const createdIds = [];
  context.after(async () => {
    try {
      if (createdIds.length) await prisma.user.deleteMany({ where: { id: { in: createdIds } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  const storage = new MemoryObjectStorage();
  const app = createApp({ prisma, storage });
  const csrf = await request(app).get("/api/auth/csrf-token");
  const csrfPair = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");
  function submit(path, input) {
    return request(app).post(path).set("Origin", ORIGIN)
      .set("Cookie", csrfPair).set("X-CSRF-Token", csrf.body.data.csrfToken).send(input);
  }
  async function register(input) {
    const response = await submit("/api/auth/signup", input);
    if (response.status === 201) createdIds.push(response.body.data.id);
    return response;
  }

  const signup = await register(original);
  assert.equal(signup.status, 201);
  const other = {
    ...original, loginId: `u_${tag}`, email: `other-${original.email}`, nickname: `Other${tag}`,
  };
  for (const [field, value] of [
    ["loginId", original.loginId],
    ["email", original.email.toUpperCase()],
    ["nickname", original.nickname.toUpperCase()],
  ]) {
    const duplicate = await register({ ...other, [field]: value });
    assert.equal(duplicate.status, 409, field);
    assert.equal(duplicate.body.error.code, "DUPLICATE_ACCOUNT");
    assert.equal(duplicate.body.error.field, field);
  }

  for (const loginId of [original.loginId.toUpperCase(), original.email.toUpperCase()]) {
    const login = await submit("/api/auth/login", { loginId, password: original.password });
    assert.equal(login.status, 200, loginId);
    assert.equal(login.body.data.id, signup.body.data.id);
  }

  const sessionCookie = cookiePair(signup.headers["set-cookie"], "pjoin_session");
  const uploadCsrf = await request(app).get("/api/auth/csrf-token").set("Cookie", sessionCookie);
  const uploadCsrfCookie = cookiePair(uploadCsrf.headers["set-cookie"], "pjoin_csrf");
  const png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  const uploads = await Promise.all([1, 2].map(() => request(app)
    .post("/api/users/me/avatar")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionCookie}; ${uploadCsrfCookie}`)
    .set("X-CSRF-Token", uploadCsrf.body.data.csrfToken)
    .attach("image", png, "avatar.png")));
  assert.deepEqual(uploads.map((response) => response.status), [200, 200]);
  const saved = await prisma.user.findUnique({
    where: { id: signup.body.data.id },
    select: { profileImageKey: true },
  });
  assert.ok(saved.profileImageKey);
  assert.deepEqual([...storage.objects.keys()], [saved.profileImageKey]);
});
