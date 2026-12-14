import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import request from "supertest";
import { createApp } from "./app.js";
import { hashPassword } from "./auth/password.js";
import { calculateSessionExpiresAt, SESSION_IDLE_TIMEOUT_MS } from "./auth/session-policy.js";
import { createAvatarFilesRouter, localAvatarConfiguration, LocalAvatarStorage } from "./storage/local.js";
import { syncFeaturedRepositories } from "./github/repositories.js";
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

test("the common error handler covers missing routes, known errors, and unexpected failures", async (context) => {
  const now = new Date();
  const prisma = {
    session: {
      findUnique: async () => ({
        id: SESSION_ID,
        userId: USER_ID,
        authVersion: 0,
        lastActivityAt: now,
        expiresAt: calculateSessionExpiresAt(now),
        user: user("unused-hash"),
      }),
    },
    user: {
      findUnique: async () => {
        throw Object.assign(new Error("private database detail"), { code: "P2025", status: 404 });
      },
    },
  };
  context.mock.method(console, "error", () => {});
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });
  const cookie = `pjoin_session=${SESSION_ID}`;

  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: "ok", service: "p-join-api" });

  const missing = await request(app).get("/api/nonexistent-route");
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, {
    error: { code: "NOT_FOUND", message: "요청한 API 경로를 찾을 수 없습니다." },
  });
  const missingMutation = await request(app).post("/api/nonexistent-route");
  assert.equal(missingMutation.status, 404);
  assert.deepEqual(missingMutation.body, missing.body);

  const preflight = await request(app).options("/api/auth/login")
    .set("Origin", ORIGIN).set("Access-Control-Request-Method", "POST");
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], ORIGIN);
  const blocked = await request(app).post("/api/auth/login").send({});
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, "INVALID_ORIGIN");

  const invalidProject = await request(app).get("/api/projects/me?page=invalid").set("Cookie", cookie);
  assert.equal(invalidProject.status, 400);
  assert.equal(invalidProject.body.error.code, "INVALID_PAGINATION");

  const failed = await request(app).get("/api/users/me").set("Cookie", cookie);
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, {
    error: { code: "INTERNAL_SERVER_ERROR", message: "서버에서 오류가 발생했습니다." },
  });
});

test("createApp enforces CSRF and manages login/logout cookies", async () => {
  const password = "correct-password";
  const account = user(await hashPassword(password));
  let storedSession = null;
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
      deleteMany: async ({ where }) => {
        if (where.id !== storedSession?.id) return { count: 0 };
        storedSession = null;
        return { count: 1 };
      },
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
  const secondTab = await request(app).get("/api/auth/csrf-token")
    .set("Cookie", `${sessionPair}; ${refreshedCsrfPair}`);
  assert.equal(secondTab.body.data.csrfToken, token);
  assert.equal(secondTab.headers["set-cookie"], undefined);
  const logout = await request(app)
    .post("/api/auth/logout")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${refreshedCsrfPair}`)
    .set("X-CSRF-Token", token);
  assert.equal(logout.status, 204);
  assert.equal(storedSession, null);
  assert.equal(logout.headers["set-cookie"], undefined);
  const oldSession = await request(app).get("/api/auth/me").set("Cookie", sessionPair);
  assert.equal(oldSession.status, 401);
  const nextCsrf = await request(app).get("/api/auth/csrf-token")
    .set("Cookie", `${sessionPair}; ${refreshedCsrfPair}`);
  assert.equal(nextCsrf.status, 200);
  assert.notEqual(nextCsrf.body.data.csrfToken, token);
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

  const malformed = await request(app)
    .post("/api/users/me/avatar")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${csrfPair}`)
    .set("X-CSRF-Token", csrf.body.data.csrfToken)
    .set("Content-Type", "multipart/form-data")
    .send("broken form");
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, "INVALID_FILE");
  assert.equal(malformed.body.error.field, "image");
});

test("local avatar uploads persist as WebP and replacement removes the old file", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "pjoin-avatars-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const storage = new LocalAvatarStorage(localAvatarConfiguration({
    NODE_ENV: "production",
    AVATAR_UPLOAD_DIR: directory,
    AVATAR_PUBLIC_BASE_URL: "https://api.example.test/uploads",
  }, "/unused", 4000));
  const now = new Date();
  const account = { ...user("unused-hash"), profileImageKey: null };
  const session = {
    id: SESSION_ID,
    userId: USER_ID,
    authVersion: 0,
    lastActivityAt: now,
    expiresAt: calculateSessionExpiresAt(now),
    user: account,
  };
  const prisma = {
    user: {
      findUnique: async () => ({ ...account }),
      updateMany: async ({ data }) => {
        account.profileImageKey = data.profileImageKey;
        return { count: 1 };
      },
    },
    session: {
      findUnique: async () => session,
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: (operation) => operation(prisma),
  };
  const app = createApp({ prisma, storage, publicUploads: createAvatarFilesRouter(storage, prisma) });
  const sessionPair = `pjoin_session=${SESSION_ID}`;
  const csrf = await request(app).get("/api/auth/csrf-token").set("Cookie", sessionPair);
  const csrfPair = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");
  const png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  const upload = () => request(app).post("/api/users/me/avatar")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${csrfPair}`)
    .set("X-CSRF-Token", csrf.body.data.csrfToken)
    .attach("image", png, "avatar.png");

  const first = await upload();
  assert.equal(first.status, 200);
  assert.equal(new URL(first.body.data.avatarUrl).origin, "https://api.example.test");
  const firstPath = new URL(first.body.data.avatarUrl).pathname;
  const currentSession = await request(app).get("/api/auth/me").set("Cookie", sessionPair);
  assert.equal(currentSession.status, 200);
  assert.equal(currentSession.body.data.avatarUrl, first.body.data.avatarUrl);
  const stored = await readFile(join(directory, account.profileImageKey));
  assert.equal((await sharp(stored).metadata()).format, "webp");
  const served = await request(app).get(firstPath);
  assert.equal(served.status, 200);
  assert.match(served.headers["content-type"], /^image\/webp/);

  const second = await upload();
  assert.equal(second.status, 200);
  const secondPath = new URL(second.body.data.avatarUrl).pathname;
  assert.notEqual(secondPath, firstPath);
  assert.equal((await request(app).get(firstPath)).status, 404);
  assert.equal((await request(app).get(secondPath)).status, 200);

  const maxSizeImage = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 - png.length)]);
  const atLimit = await request(app).post("/api/users/me/avatar")
    .set("Origin", ORIGIN)
    .set("Cookie", `${sessionPair}; ${csrfPair}`)
    .set("X-CSRF-Token", csrf.body.data.csrfToken)
    .attach("image", maxSizeImage, "max-size.png");
  assert.equal(atLimit.status, 200);

  const restartedStorage = new LocalAvatarStorage(localAvatarConfiguration({
    NODE_ENV: "production",
    AVATAR_UPLOAD_DIR: directory,
    AVATAR_PUBLIC_BASE_URL: "https://api.example.test/uploads",
  }, "/unused", 4000));
  const restartedApp = createApp({
    prisma,
    storage: restartedStorage,
    publicUploads: createAvatarFilesRouter(restartedStorage, prisma),
  });
  const returnedUrl = new URL(atLimit.body.data.avatarUrl);
  const afterRestart = await request(restartedApp).get(returnedUrl.pathname);
  assert.equal(afterRestart.status, 200);
  assert.match(afterRestart.headers["content-type"], /^image\/webp/);
  assert.deepEqual(afterRestart.body, await readFile(join(directory, account.profileImageKey)));
  assert.equal(afterRestart.headers["cache-control"], "no-store");

  account.status = "WITHDRAWN";
  await request(restartedApp).get(returnedUrl.pathname)
    .set("If-None-Match", afterRestart.headers.etag).expect(404);
  await request(restartedApp).head(returnedUrl.pathname).expect(404);
  assert.deepEqual(await readFile(join(directory, account.profileImageKey)), afterRestart.body);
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

test("production boot requires secure cookies and CSRF but isolates Google configuration failures", async (context) => {
  for (const name of [
    "NODE_ENV", "COOKIE_SECURE", "CSRF_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URIS", "FRONTEND_ORIGINS", "TRUST_PROXY",
  ]) {
    const previous = process.env[name];
    context.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  process.env.NODE_ENV = "production";
  process.env.FRONTEND_ORIGINS = "https://app.example.com";
  process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
  delete process.env.GOOGLE_CLIENT_SECRET;
  process.env.GOOGLE_REDIRECT_URIS = "https://app.example.com/api/auth/google/callback";
  process.env.TRUST_PROXY = "1";
  const create = () => createApp({ prisma: {}, storage: new MemoryObjectStorage() });

  process.env.COOKIE_SECURE = "false";
  assert.throws(create, /COOKIE_SECURE/);
  process.env.COOKIE_SECURE = "";
  process.env.CSRF_SECRET = "replace-with-at-least-32-random-bytes";
  assert.throws(create, /CSRF_SECRET/);
  process.env.CSRF_SECRET = randomBytes(32).toString("base64");

  const api = request(create());
  assert.equal((await api.get("/health")).status, 200);
  const response = await api.get("/api/auth/csrf-token");
  assert.equal(response.status, 200);
  assert.match(cookie(response.headers["set-cookie"], "pjoin_csrf"), /; Secure(?:;|$)/i);

  context.mock.method(console, "error", () => {});
  const startGoogle = (returnTo) => api.get("/api/auth/google")
    .set("Host", "internal-api:4000")
    .set("X-Forwarded-Host", "app.example.com")
    .set("X-Forwarded-Proto", "https")
    .query({ returnTo });

  const destination = "/project/123?tab=issues#open";
  const unavailable = await startGoogle(destination);
  assert.equal(unavailable.status, 302);
  const loginUrl = new URL(unavailable.headers.location);
  assert.equal(loginUrl.origin + loginUrl.pathname, "https://app.example.com/login");
  assert.equal(loginUrl.searchParams.get("reason"), "google-unavailable");
  assert.equal(loginUrl.searchParams.get("returnTo"), destination);

  const unsafe = await startGoogle("//external.example");
  assert.equal(new URL(unsafe.headers.location).searchParams.get("returnTo"), "/dashboard");

  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  const available = await startGoogle(destination);
  assert.equal(available.status, 302);
  const authorization = new URL(available.headers.location);
  assert.equal(authorization.origin, "https://accounts.google.com");
  assert.equal(authorization.searchParams.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URIS);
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
  const createdProjectIds = [];
  const createdTechStackIds = [];
  context.after(async () => {
    try {
      if (createdProjectIds.length) await prisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
      if (createdTechStackIds.length) await prisma.techStack.deleteMany({ where: { id: { in: createdTechStackIds } } });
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
  const originalSession = cookiePair(signup.headers["set-cookie"], "pjoin_session");
  const priorSessionId = cookieValue(originalSession);
  const sameBrowserCsrf = cookiePair(signup.headers["set-cookie"], "pjoin_csrf");
  const sameBrowserLogin = await request(app).post("/api/auth/login")
    .set("Origin", ORIGIN)
    .set("Cookie", `${originalSession}; ${sameBrowserCsrf}`)
    .set("X-CSRF-Token", cookieValue(sameBrowserCsrf))
    .send({ loginId: original.loginId, password: original.password });
  assert.equal(sameBrowserLogin.status, 200);
  const nextSession = cookiePair(sameBrowserLogin.headers["set-cookie"], "pjoin_session");
  assert.notEqual(cookieValue(nextSession), priorSessionId);
  assert.equal(await prisma.session.count({ where: { userId: signup.body.data.id } }), 1);
  assert.equal(await prisma.session.findUnique({ where: { id: priorSessionId } }), null);
  const nextCsrf = cookiePair(sameBrowserLogin.headers["set-cookie"], "pjoin_csrf");
  for (const recruitmentTarget of [0, 1]) {
    const rejected = await request(app).post("/api/projects")
      .set("Origin", ORIGIN)
      .set("Cookie", `${nextSession}; ${nextCsrf}`)
      .set("X-CSRF-Token", cookieValue(nextCsrf))
      .send({ title: "모집 인원 검증", description: "프로젝트 생성의 모집 인원 하한을 검증합니다.", recruitmentTarget });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error.code, "INVALID_PROJECT_INPUT");
  }
  const project = await request(app).post("/api/projects")
    .set("Origin", ORIGIN)
    .set("Cookie", `${nextSession}; ${nextCsrf}`)
    .set("X-CSRF-Token", cookieValue(nextCsrf))
    .send({ title: "프로젝트 생성 테스트", description: "로그인한 소유자의 멤버십을 함께 저장합니다." });
  assert.equal(project.status, 201);
  createdProjectIds.push(project.body.data.id);
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.body.data.id, userId: signup.body.data.id } },
  });
  assert.ok(membership);
  assert.equal(project.body.data.recruitmentTarget, null);
  const projectPath = `/api/projects/${project.body.data.id}`;
  const overviewPath = `${projectPath}/overview`;
  const member = await register({
    ...original, loginId: `m_${tag}`, email: `m_${tag}@example.test`, nickname: `Member${tag}`,
  });
  assert.equal(member.status, 201);
  const memberSession = cookiePair(member.headers["set-cookie"], "pjoin_session");
  assert.equal((await request(app).get(overviewPath)).status, 401);
  assert.equal((await request(app).get("/api/me/projects")).status, 401);
  assert.equal((await request(app).get(overviewPath).set("Cookie", memberSession)).status, 403);
  const ownerOverview = await request(app).get(overviewPath).set("Cookie", nextSession);
  assert.equal(ownerOverview.status, 200);
  assert.equal(ownerOverview.body.data.isOwner, true);
  const memberKey = { projectId: project.body.data.id, userId: member.body.data.id };
  await prisma.projectMember.create({ data: { ...memberKey, joinedAt: new Date() } });
  const memberOverview = await request(app).get(overviewPath).set("Cookie", memberSession);
  assert.equal(memberOverview.status, 200);
  assert.match(memberOverview.headers["cache-control"], /private, no-store/);
  assert.equal(memberOverview.body.data.isOwner, false);
  assert.equal(memberOverview.body.data.memberCount, 2);
  const memberList = await request(app).get(`${projectPath}/members`).set("Cookie", memberSession);
  assert.equal(memberList.status, 200);
  assert.deepEqual(memberList.body.data.items.map(({ role }) => role), ["OWNER", "MEMBER"]);
  assert.equal(memberList.body.data.items[1].email, undefined);
  const participating = await request(app).get("/api/me/projects").set("Cookie", memberSession);
  assert.equal(participating.status, 200);
  assert.deepEqual(participating.body.data.items.map(({ projectId }) => projectId), [project.body.data.id]);
  assert.equal(participating.body.data.nextCursor, null);
  assert.equal((await request(app).get("/api/projects/me").set("Cookie", memberSession)).body.data.items.length, 0);
  await prisma.projectMember.delete({ where: { projectId_userId: memberKey } });
  assert.equal((await request(app).get(overviewPath).set("Cookie", memberSession)).status, 403);
  function updateProjectFields(fields) {
    return request(app).patch(projectPath)
      .set("Origin", ORIGIN)
      .set("Cookie", `${nextSession}; ${nextCsrf}`)
      .set("X-CSRF-Token", cookieValue(nextCsrf))
      .send(fields);
  }
  const coverImageUrl = "https://example.test/cover.png";
  const rejectedCoverUpdate = await updateProjectFields({ coverImageUrl });
  assert.equal(rejectedCoverUpdate.status, 400);
  assert.equal(rejectedCoverUpdate.body.error.code, "INVALID_PROJECT_INPUT");
  const rejectedCoverCreate = await request(app).post("/api/projects")
    .set("Origin", ORIGIN)
    .set("Cookie", `${nextSession}; ${nextCsrf}`)
    .set("X-CSRF-Token", cookieValue(nextCsrf))
    .send({ title: "대표 이미지 등록 테스트", description: "대표 이미지가 포함된 프로젝트는 등록할 수 없습니다.", coverImageUrl });
  assert.equal(rejectedCoverCreate.status, 400);
  assert.equal(rejectedCoverCreate.body.error.code, "INVALID_PROJECT_INPUT");
  for (const invalid of [-1, 1.5, "3", 2_147_483_648]) {
    assert.equal((await updateProjectFields({ recruitmentTarget: invalid })).body.error.code, "INVALID_PROJECT_INPUT");
  }
  for (const target of [0, 3, null]) {
    const update = await updateProjectFields({ recruitmentTarget: target });
    assert.equal(update.status, 200);
    assert.equal(update.body.data.recruitmentTarget, target);
    const owned = await request(app).get("/api/projects/me")
      .query({ projectId: project.body.data.id })
      .set("Cookie", nextSession);
    assert.equal(owned.status, 200);
    assert.equal(owned.body.data.items[0].memberCount, 1);
    assert.equal(owned.body.data.items[0].recruitmentTarget, target);
    const detail = await request(app).get(projectPath);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.currentRecruitmentCount, 0);
    assert.equal(detail.body.data.recruitmentTarget, target);
  }
  assert.deepEqual(project.body.data.collaborationLinks, []);
  const links = [
    { title: "  팀 문서  ", url: "https://docs.example.test/team" },
    { title: "스프린트 보드", url: "https://board.example.test/sprints" },
    { title: "일정", url: "https://example.test/calendar" },
    { title: "회의록", url: "https://example.test/notes" },
  ];
  for (const invalid of [
    [...links, links[0]],
    null, { title: "링크", url: "https://example.test" },
    [{ title: " ", url: "https://example.test" }],
    [{ title: "링크", url: "javascript:alert(1)" }],
    [{ title: "링크", url: "https://user:secret@example.test" }],
    [{ title: "링크", url: "https://example.test", extra: "unexpected" }],
  ]) {
    assert.equal((await updateProjectFields({ collaborationLinks: invalid })).body.error.code, "INVALID_PROJECT_INPUT");
  }
  assert.equal((await request(app).patch(projectPath).set("Origin", ORIGIN).send({ collaborationLinks: links })).status, 401);
  const tooManyOnCreate = await request(app).post("/api/projects")
    .set("Origin", ORIGIN)
    .set("Cookie", `${nextSession}; ${nextCsrf}`)
    .set("X-CSRF-Token", cookieValue(nextCsrf))
    .send({ title: "협업 링크 제한 검증", description: "링크 최대 개수를 생성에서도 확인합니다.", collaborationLinks: [...links, links[0]] });
  assert.equal(tooManyOnCreate.status, 400);
  assert.equal(tooManyOnCreate.body.error.code, "INVALID_PROJECT_INPUT");
  const linkUpdate = await updateProjectFields({ collaborationLinks: links });
  assert.equal(linkUpdate.status, 200);
  const savedLinks = [{ ...links[0], title: "팀 문서" }, ...links.slice(1)];
  assert.deepEqual(linkUpdate.body.data.collaborationLinks, savedLinks);
  const ownedWithLinks = await request(app).get("/api/projects/me")
    .query({ projectId: project.body.data.id })
    .set("Cookie", nextSession);
  assert.deepEqual(ownedWithLinks.body.data.items[0].collaborationLinks, savedLinks);
  assert.equal((await request(app).get(projectPath)).body.data.collaborationLinks, undefined);
  const removedLinks = await updateProjectFields({ collaborationLinks: [] });
  assert.equal(removedLinks.status, 200);
  assert.deepEqual(removedLinks.body.data.collaborationLinks, []);
  const logoUrl = "https://example.test/react.svg";
  const techStack = await prisma.techStack.create({ data: { name: `React ${tag}`, logoUrl } });
  createdTechStackIds.push(techStack.id);
  await prisma.projectTechStack.create({ data: { projectId: project.body.data.id, techStackId: techStack.id } });
  await prisma.user.update({ where: { id: signup.body.data.id }, data: { bio: "공개 소개글", portfolioUrl: "https://example.test/portfolio" } });
  const publicDetail = await request(app).get(projectPath);
  assert.equal(publicDetail.status, 200);
  assert.deepEqual(publicDetail.body.data.owner, {
    userId: signup.body.data.id, nickname: original.nickname, avatarUrl: null, bio: "공개 소개글",
    websiteUrl: "https://example.test/portfolio", githubUrl: null, featuredRepositories: [],
  });
  assert.equal(publicDetail.body.data.likeCount, 0);
  assert.equal(publicDetail.body.data.techStacks[0].techStackId, techStack.id);
  assert.equal(publicDetail.body.data.techStacks[0].officialLogoUrl, logoUrl);
  const signedInDetail = await request(app).get(projectPath).set("Cookie", nextSession);
  assert.deepEqual(signedInDetail.body, publicDetail.body);
  const recruited = await register({
    ...original, loginId: `r_${tag}`, email: `r_${tag}@example.test`, nickname: `Crew${tag}`,
  });
  assert.equal(recruited.status, 201);
  const recruitedMembership = { projectId: project.body.data.id, userId: recruited.body.data.id };
  await prisma.projectMember.create({ data: { ...recruitedMembership, joinedAt: new Date() } });
  const recruitedDetail = await request(app).get(projectPath);
  assert.equal(recruitedDetail.status, 200);
  assert.equal(recruitedDetail.body.data.currentRecruitmentCount, 1);
  await prisma.user.update({
    where: { id: recruitedMembership.userId },
    data: { status: "WITHDRAWN" },
  });
  const withdrawnMemberDetail = await request(app).get(projectPath);
  assert.equal(withdrawnMemberDetail.status, 200);
  assert.equal(withdrawnMemberDetail.body.data.currentRecruitmentCount, 0);
  await prisma.user.update({
    where: { id: recruitedMembership.userId },
    data: { status: "ACTIVE" },
  });
  await prisma.projectMember.delete({ where: { projectId_userId: recruitedMembership } });
  const formerMemberDetail = await request(app).get(projectPath);
  assert.equal(formerMemberDetail.status, 200);
  assert.equal(formerMemberDetail.body.data.currentRecruitmentCount, 0);
  assert.equal((await request(app).get("/api/projects/me")).status, 401);
  assert.equal((await request(app).get("/api/projects/invalid")).body.error.code, "INVALID_PROJECT_ID");
  assert.equal((await request(app).get("/api/projects").query({ limit: 0 })).body.error.code, "INVALID_QUERY");
  assert.equal((await request(app).get("/api/projects").query({ cursor: "bad" })).body.error.code, "INVALID_CURSOR");
  const invalidSearch = await request(app).get("/api/projects").query({ q: "react\0" });
  assert.equal(invalidSearch.status, 400);
  assert.equal(invalidSearch.body.error.code, "INVALID_QUERY");
  const emojiTitle = "😀".repeat(51);
  const emojiProject = await request(app).post("/api/projects")
    .set("Origin", ORIGIN)
    .set("Cookie", `${nextSession}; ${nextCsrf}`)
    .set("X-CSRF-Token", cookieValue(nextCsrf))
    .send({ title: emojiTitle, description: "이모지 제목 검색을 검증하는 프로젝트입니다.", recruitmentTarget: 2 });
  assert.equal(emojiProject.status, 201);
  assert.equal(emojiProject.body.data.recruitmentTarget, 2);
  createdProjectIds.push(emojiProject.body.data.id);
  const emojiSearch = await request(app).get("/api/projects").query({ q: `  ${emojiTitle}  ` });
  assert.equal(emojiSearch.status, 200);
  assert.deepEqual(emojiSearch.body.data.items.map(({ id }) => id), [emojiProject.body.data.id]);

  const stackAlias = `도커 컨테이너 ${tag}`;
  const anotherTechStack = await prisma.techStack.create({
    data: { name: `Docker ${tag}`, searchKeywords: stackAlias },
  });
  createdTechStackIds.push(anotherTechStack.id);
  const profilePath = "/api/users/me";
  const profileStackIds = [anotherTechStack.id, techStack.id];
  for (const techStackIds of [profileStackIds, [techStack.id], []]) {
    const saved = await request(app).patch(profilePath)
      .set("Origin", ORIGIN)
      .set("Cookie", `${nextSession}; ${nextCsrf}`)
      .set("X-CSRF-Token", cookieValue(nextCsrf))
      .send({ techStackIds });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.data.techStacks.map(({ techStackId }) => techStackId), techStackIds);
    const reloaded = await request(app).get(profilePath).set("Cookie", nextSession);
    assert.equal(reloaded.status, 200);
    assert.deepEqual(reloaded.body.data.techStacks, saved.body.data.techStacks);
  }
  const secondProject = await prisma.project.create({ data: {
    ownerId: signup.body.data.id,
    title: "프로젝트 생성 테스트 두 번째",
    description: "동일한 생성 시각으로 목록 조회와 필터를 검증합니다.",
    createdAt: new Date(publicDetail.body.data.createdAt),
    lifecycleStatus: "completed",
    projectTechStacks: { create: [techStack.id, anotherTechStack.id].map((techStackId, displayOrder) =>
      ({ techStackId, displayOrder })) },
  } });
  createdProjectIds.push(secondProject.id);
  assert.equal(await prisma.projectMember.count({ where: { projectId: secondProject.id } }), 0);
  const originMemberships = await request(app).get("/api/me/projects").set("Cookie", nextSession);
  assert.equal(originMemberships.status, 200);
  assert.ok(originMemberships.body.data.items.every(({ projectId }) => projectId !== secondProject.id));
  const selectedProjects = [];
  let overviewCursor;
  do {
    const overviewPage = await request(app).get("/api/me/projects")
      .query({ includeOwned: "true", limit: 1, ...(overviewCursor && { cursor: overviewCursor }) })
      .set("Cookie", nextSession);
    assert.equal(overviewPage.status, 200);
    selectedProjects.push(...overviewPage.body.data.items.map(({ projectId }) => projectId));
    assert.ok(selectedProjects.length <= 3);
    overviewCursor = overviewPage.body.data.nextCursor;
  } while (overviewCursor);
  assert.deepEqual(selectedProjects, [
    emojiProject.body.data.id,
    ...[project.body.data.id, secondProject.id].sort().reverse(),
  ]);
  const outsiderOverviewList = await request(app).get("/api/me/projects")
    .query({ includeOwned: "true" }).set("Cookie", memberSession);
  assert.equal(outsiderOverviewList.status, 200);
  assert.deepEqual(outsiderOverviewList.body.data.items, []);

  for (const sort of ["createdAt_desc", "likeCount_desc"]) {
    for (const q of [`docker ${tag}`, stackAlias]) {
      const match = await request(app).get("/api/projects")
        .query({ q, sort, techStackIds: [techStack.id, anotherTechStack.id].join(",") });
      assert.equal(match.status, 200);
      assert.deepEqual(match.body.data.items.map(({ id }) => id), [secondProject.id]);
    }
    const excluded = await request(app).get("/api/projects")
      .query({ q: stackAlias, sort, techStackIds: "00000000-0000-4000-8000-000000000099" });
    assert.equal(excluded.status, 200);
    assert.deepEqual(excluded.body.data.items, []);
  }
  const query = { q: "  프로젝트 생성 테스트 ", techStackIds: techStack.id, limit: 1 };
  const firstPage = await request(app).get("/api/projects").query(query);
  assert.equal(firstPage.status, 200);
  assert.ok(firstPage.body.data.nextCursor);
  const secondPage = await request(app).get("/api/projects").query({ ...query, cursor: firstPage.body.data.nextCursor });
  assert.equal(secondPage.status, 200);
  assert.equal(secondPage.body.data.nextCursor, null);
  assert.deepEqual(
    [...firstPage.body.data.items, ...secondPage.body.data.items].map(({ id }) => id),
    [project.body.data.id, secondProject.id].sort().reverse(),
  );
  const andFilter = await request(app).get("/api/projects").query({
    techStackIds: [techStack.id, anotherTechStack.id].join(","),
  });
  assert.equal(andFilter.status, 200);
  assert.deepEqual(andFilter.body.data.items.map(({ id }) => id), [secondProject.id]);
  assert.equal(andFilter.body.data.items[0].lifecycleStatus, "completed");
  assert.deepEqual(andFilter.body.data.items[0].techStacks.map(({ officialLogoUrl }) => officialLogoUrl), [logoUrl, null]);
  const reaction = { userId: signup.body.data.id, projectId: project.body.data.id };
  await prisma.like.create({ data: reaction });
  await prisma.bookmark.create({ data: { ...reaction, projectId: secondProject.id } });
  const likesQuery = { ...query, sort: "likeCount_desc" };
  const likesFirst = await request(app).get("/api/projects").query(likesQuery);
  assert.equal(likesFirst.status, 200);
  assert.deepEqual(likesFirst.body.data.items.map(({ id, likeCount }) => [id, likeCount]), [
    [project.body.data.id, 1],
  ]);
  assert.ok(likesFirst.body.data.nextCursor);
  const likesSecond = await request(app).get("/api/projects")
    .query({ ...likesQuery, cursor: likesFirst.body.data.nextCursor });
  assert.equal(likesSecond.status, 200);
  assert.deepEqual(likesSecond.body.data.items.map(({ id, likeCount }) => [id, likeCount]), [
    [secondProject.id, 0],
  ]);
  assert.equal(likesSecond.body.data.nextCursor, null);
  for (const [wrongQuery, cursor] of [
    [query, likesFirst.body.data.nextCursor],
    [likesQuery, firstPage.body.data.nextCursor],
  ]) {
    const rejected = await request(app).get("/api/projects").query({ ...wrongQuery, cursor });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error.code, "INVALID_CURSOR");
  }
  for (const sort of ["createdAt_desc", "likeCount_desc"]) {
    for (const [recruitmentStatus, expectedId] of [
      ["open", project.body.data.id],
      ["closed", secondProject.id],
    ]) {
      const filtered = await request(app).get("/api/projects").query({ ...query, sort, recruitmentStatus });
      assert.equal(filtered.status, 200);
      assert.deepEqual(filtered.body.data.items.map(({ id }) => id), [expectedId]);
      assert.equal(filtered.body.data.nextCursor, null);
    }
  }
  const kstDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", dateStyle: "short",
  });
  const today = new Date(kstDate.format(new Date()));
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  await prisma.project.update({
    where: { id: project.body.data.id }, data: { recruitmentEndDate: today },
  });
  const openToday = await request(app).get("/api/projects").query({ ...likesQuery, recruitmentStatus: "open" });
  assert.deepEqual(openToday.body.data.items.map(({ id }) => id), [project.body.data.id]);

  await prisma.project.update({
    where: { id: project.body.data.id }, data: { recruitmentEndDate: yesterday },
  });
  const closedEarlyPath = `/api/projects/${emojiProject.body.data.id}`;
  const closeEarly = (body) => request(app).patch(closedEarlyPath)
    .set("Origin", ORIGIN)
    .set("Cookie", `${nextSession}; ${nextCsrf}`)
    .set("X-CSRF-Token", cookieValue(nextCsrf))
    .send(body);
  assert.equal((await closeEarly({ recruitmentEndAt: "2099-12-31" })).status, 200);
  assert.equal((await closeEarly({ closeRecruitment: true, recruitmentTarget: 6 })).status, 400);
  const closedEarly = await closeEarly({ closeRecruitment: true });
  assert.equal(closedEarly.status, 200);
  assert.equal(closedEarly.body.data.recruitmentEndAt, "2099-12-31");
  assert.equal(closedEarly.body.data.lifecycleStatus, "active");
  const closedAt = closedEarly.body.data.recruitmentClosedAt;
  assert.equal(kstDate.format(new Date(closedAt)), kstDate.format(new Date()));
  const closedAgain = await closeEarly({ closeRecruitment: true });
  assert.equal(closedAgain.status, 200);
  assert.equal(closedAgain.body.data.recruitmentClosedAt, closedAt);
  assert.equal((await closeEarly({ recruitmentTarget: 6 })).status, 409);
  async function assertPublicRecruitmentClosed(expectedClosedAt) {
    const detail = await request(app).get(closedEarlyPath);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.recruitmentClosedAt, expectedClosedAt);
    assert.equal(detail.body.data.recruitmentEndAt, "2099-12-31");
    assert.equal(Object.hasOwn(detail.body.data, "recruitmentManuallyClosedAt"), false);

    for (const sort of ["createdAt_desc", "likeCount_desc"]) {
      const params = { q: emojiTitle, sort };
      const all = await request(app).get("/api/projects").query(params);
      assert.equal(all.status, 200);
      assert.equal(all.body.data.items[0].recruitmentClosedAt, expectedClosedAt);
      const open = await request(app).get("/api/projects").query({ ...params, recruitmentStatus: "open" });
      assert.equal(open.status, 200);
      assert.deepEqual(open.body.data.items, []);
      const closed = await request(app).get("/api/projects").query({ ...params, recruitmentStatus: "closed" });
      assert.equal(closed.status, 200);
      assert.equal(closed.body.data.items[0].recruitmentClosedAt, expectedClosedAt);
    }
  }

  await assertPublicRecruitmentClosed(closedAt);
  await prisma.project.update({
    where: { id: emojiProject.body.data.id },
    data: { recruitmentClosedAt: null, recruitmentManuallyClosedAt: new Date(closedAt) },
  });
  await assertPublicRecruitmentClosed(closedAt);
  await prisma.project.update({
    where: { id: emojiProject.body.data.id },
    data: { recruitmentClosedAt: new Date(closedAt), recruitmentManuallyClosedAt: null },
  });
  const closedTargetUpdate = await updateProjectFields({ recruitmentTarget: 6 });
  assert.equal(closedTargetUpdate.status, 409);
  assert.equal(closedTargetUpdate.body.error.code, "RECRUITMENT_CLOSED");
  const otherClosedUpdate = await updateProjectFields({ detailDescription: "마감 후에도 상세 설명을 수정할 수 있습니다." });
  assert.equal(otherClosedUpdate.status, 200);
  assert.equal(otherClosedUpdate.body.data.recruitmentTarget, null);
  const closedYesterday = await request(app).get("/api/projects")
    .query({ ...likesQuery, limit: 2, recruitmentStatus: "closed" });
  assert.deepEqual(closedYesterday.body.data.items.map(({ id }) => id), [project.body.data.id, secondProject.id]);
  const signedInList = await request(app).get("/api/projects")
    .query({ techStackIds: techStack.id }).set("Cookie", nextSession);
  assert.match(signedInList.headers["cache-control"], /no-store/);
  const liked = signedInList.body.data.items.find(({ id }) => id === project.body.data.id);
  const bookmarked = signedInList.body.data.items.find(({ id }) => id === secondProject.id);
  assert.deepEqual([liked.isLiked, liked.isBookmarked, liked.likeCount], [true, false, 1]);
  assert.deepEqual([bookmarked.isLiked, bookmarked.isBookmarked], [false, true]);
  const anonymousList = await request(app).get("/api/projects").query({ techStackIds: techStack.id });
  assert.ok(anonymousList.body.data.items.every(({ isLiked, isBookmarked }) => !isLiked && !isBookmarked));

  const withdrawn = await prisma.user.create({ data: {
    nickname: `Withdrawn${tag}`, bio: "비공개 소개글", profileImageKey: "hidden.webp",
    portfolioUrl: "https://example.test/hidden", status: "WITHDRAWN",
  } });
  createdIds.push(withdrawn.id);
  await prisma.project.update({ where: { id: secondProject.id }, data: { ownerId: withdrawn.id } });
  const withdrawnDetail = await request(app).get(`/api/projects/${secondProject.id}`);
  assert.deepEqual(withdrawnDetail.body.data.owner, {
    userId: withdrawn.id, nickname: "탈퇴한 사용자", avatarUrl: null, bio: null, websiteUrl: null, githubUrl: null, featuredRepositories: [],
  });
  assert.equal(Object.hasOwn(withdrawnDetail.body.data, "isLiked"), false);
  const withdrawnList = await request(app).get("/api/projects").query({ techStackIds: anotherTechStack.id });
  assert.deepEqual(withdrawnList.body.data.items[0].owner, {
    userId: withdrawn.id, nickname: "탈퇴한 사용자", avatarUrl: null,
  });
  await prisma.project.delete({ where: { id: project.body.data.id } });
  const missingDetail = await request(app).get(projectPath);
  assert.equal(missingDetail.status, 404);
  assert.equal(missingDetail.body.error.code, "PROJECT_NOT_FOUND");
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

  const sessionCookie = nextSession;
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

test("GitHub OAuth, selection, public visibility, and disconnect share one lifecycle", {
  skip: !process.env.PJOIN_TEST_DATABASE_URL && "Set PJOIN_TEST_DATABASE_URL to a migrated test database",
}, async (context) => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }),
  });
  const tag = randomBytes(6).toString("hex");
  const ownerId = String(parseInt(tag, 16));
  const users = [];
  const config = {
    FRONTEND_ORIGINS: `${ORIGIN},http://localhost:3001`,
    GITHUB_CLIENT_ID: "test-client",
    GITHUB_CLIENT_SECRET: "test-secret",
    GITHUB_REDIRECT_URI: `${ORIGIN}/api/users/me/github/callback`,
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  Object.assign(process.env, config);
  context.mock.method(console, "error", () => {});
  context.after(async () => {
    try {
      await prisma.userExternalAccount.deleteMany({ where: { userId: { in: users } } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
  const one = {
    repositoryId: "1", name: "first-repo", url: "https://github.com/test/first-repo",
    description: null, language: "JavaScript",
  };
  const two = { ...one, repositoryId: "2", name: "second-repo", url: "https://github.com/test/second-repo" };
  const repos = new Map([["1", one], ["2", two]]);
  let githubUnavailable = false;
  let slowRepository;
  const github = {
    async exchangeIdentity({ code, codeVerifier }) {
      assert.equal(code, "test-code");
      assert.match(codeVerifier, /^[\w-]{43}$/);
      return { id: ownerId, login: "test" };
    },
    async listRepositories(id, page) {
      assert.equal(id, ownerId);
      return { repositories: page === 1 ? [one] : [two], nextPage: page === 1 ? 2 : null };
    },
    async getRepository(id, owner) {
      assert.equal(owner, ownerId);
      if (id === "1" && slowRepository) {
        const { started, release } = slowRepository;
        started.resolve();
        await release.promise;
      }
      if (githubUnavailable) throw Object.assign(new Error("upstream timeout"), { code: "SERVICE_UNAVAILABLE" });
      return repos.get(id) ?? null;
    },
  };
  const app = createApp({ prisma, github, storage: new MemoryObjectStorage() });
  const path = "/api/users/me/github";
  const csrf = await request(app).get("/api/auth/csrf-token");
  const token = csrf.body.data.csrfToken;
  const csrfCookie = cookiePair(csrf.headers["set-cookie"], "pjoin_csrf");

  async function signUp(suffix) {
    const result = await request(app).post("/api/auth/signup").set("Origin", ORIGIN)
      .set("Cookie", csrfCookie).set("X-CSRF-Token", token).send({
        loginId: `g${tag}${suffix}`, email: `${tag}${suffix}@example.test`,
        nickname: `Git${tag}${suffix}`, password: "database-test-password",
      });
    assert.equal(result.status, 201);
    users.push(result.body.data.id);
    const cookies = result.headers["set-cookie"];
    const session = cookiePair(cookies, "pjoin_session");
    const csrfPair = cookiePair(cookies, "pjoin_csrf");
    return {
      id: result.body.data.id,
      session,
      mutate(method, target, body) {
        const req = request(app)[method](target).set("Origin", ORIGIN)
          .set("Cookie", [session, csrfPair]).set("X-CSRF-Token", cookieValue(csrfPair));
        return body === undefined ? req : req.send(body);
      },
    };
  }

  async function start(user) {
    const response = await user.mutate("post", `${path}/connect`);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const authorization = new URL(response.body.data.authorizationUrl);
    assert.equal(authorization.origin, "https://github.com");
    assert.equal(authorization.searchParams.get("scope"), "");
    assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
    return authorization.searchParams.get("state");
  }

  function callback(user, state) {
    return request(app).get(`${path}/callback`).query({ state, code: "test-code" }).set("Cookie", user.session);
  }

  const user = await signUp("a");
  const other = await signUp("b");
  assert.equal((await request(app).get(path)).status, 401);
  const wrongOrigin = await user.mutate("post", `${path}/connect`).set("Origin", "http://localhost:3001");
  assert.equal(wrongOrigin.status, 403);
  assert.equal(wrongOrigin.body.error.code, "INVALID_ORIGIN");
  const state = await start(user);
  assert.match((await callback(other, state)).headers.location, /github=failed$/);
  assert.match((await callback(user, state)).headers.location, /github=connected$/);
  assert.match((await callback(user, state)).headers.location, /github=failed$/);
  assert.match((await callback(other, await start(other))).headers.location, /github=conflict$/);

  const secondPage = await request(app).get(`${path}/repositories?page=2`).set("Cookie", user.session);
  assert.deepEqual(secondPage.body.data, { repositories: [two], nextPage: null });

  const savePath = `${path}/featured-repositories`;
  assert.equal((await user.mutate("put", savePath, { repositoryIds: ["2", "1"] })).status, 200);
  for (const repositoryIds of [["2", "2"], ["2", "1", "3", "4"], ["3"]]) {
    assert.equal((await user.mutate("put", savePath, { repositoryIds })).status, 400);
  }
  async function cards() {
    const profile = await request(app).get(`/api/users/${user.id}`);
    assert.equal(profile.status, 200);
    return profile.body.data.featuredRepositories;
  }
  assert.deepEqual((await cards()).map(({ name }) => name), [two.name, one.name]);
  assert.equal(Object.hasOwn((await cards())[0], "repositoryId"), false);

  slowRepository = { started: Promise.withResolvers(), release: Promise.withResolvers() };
  const slowSave = user.mutate("put", savePath, { repositoryIds: ["1", "2"] }).then((response) => response);
  await slowRepository.started.promise;
  const newerSave = await user.mutate("put", savePath, { repositoryIds: ["2"] });
  slowRepository.release.resolve();
  assert.equal(newerSave.status, 200);
  const staleSave = await slowSave;
  assert.equal(staleSave.status, 409);
  assert.equal(staleSave.body.error.code, "GITHUB_SELECTION_CONFLICT");
  assert.deepEqual((await cards()).map(({ name }) => name), [two.name]);
  slowRepository = null;
  assert.equal((await user.mutate("put", savePath, { repositoryIds: ["2", "1"] })).status, 200);

  const now = Date.now();
  const accountWhere = { account: { userId: user.id } };
  assert.equal((await request(app).get(`/api/users/${user.id}`)).body.data.githubUrl, "https://github.com/test");
  await prisma.gitHubRepository.updateMany({
    where: { ...accountWhere, repositoryId: "2" }, data: { nextCheckAt: new Date(now - 1000) },
  });
  const pendingVerification = { started: Promise.withResolvers(), release: Promise.withResolvers() };
  slowRepository = pendingVerification;
  const reorder = user.mutate("put", savePath, { repositoryIds: ["2", "1"] }).then((response) => response);
  await pendingVerification.started.promise;
  try {
    await syncFeaturedRepositories(prisma, { ...github, getRepository: async () => null });
  } finally {
    pendingVerification.release.resolve();
    slowRepository = null;
  }
  assert.equal((await reorder).status, 409);
  assert.deepEqual((await cards()).map(({ name }) => name), [one.name]);
  assert.equal((await user.mutate("put", savePath, { repositoryIds: ["2", "1"] })).status, 200);

  githubUnavailable = true;
  await prisma.gitHubRepository.updateMany({
    where: accountWhere, data: { nextCheckAt: new Date(now - 1000) },
  });
  await syncFeaturedRepositories(prisma, github);
  assert.equal((await cards()).length, 2);

  await prisma.gitHubRepository.updateMany({
    where: accountWhere,
    data: { lastVerifiedAt: new Date(now - 24 * 60 * 60_000), nextCheckAt: new Date(now - 1000) },
  });
  assert.deepEqual(await cards(), []);
  await syncFeaturedRepositories(prisma, github);
  assert.deepEqual(await cards(), []);
  githubUnavailable = false;
  repos.delete("2");
  repos.set("1", { ...one, name: "first-repo-renamed", url: "https://github.com/new-owner-name/first-repo-renamed", ownerLogin: "new-owner-name" });
  await syncFeaturedRepositories(prisma, github, { now: () => now + 61 * 60_000 });
  assert.deepEqual((await cards()).map(({ name }) => name), ["first-repo-renamed"]);
  const settings = await request(app).get(path).set("Cookie", user.session);
  assert.deepEqual(settings.body.data.selections.map(({ unavailable }) => unavailable), [true, false]);
  assert.equal(settings.body.data.login, "new-owner-name");
  assert.equal((await request(app).get(`/api/users/${user.id}`)).body.data.githubUrl, "https://github.com/new-owner-name");

  repos.set("2", two);
  await syncFeaturedRepositories(prisma, github);
  assert.equal((await cards()).length, 1);
  assert.equal((await user.mutate("put", savePath, { repositoryIds: ["2"] })).status, 200);
  assert.deepEqual((await cards()).map(({ name }) => name), [two.name]);

  await prisma.gitHubRepository.updateMany({
    where: accountWhere, data: { nextCheckAt: new Date(Date.now() - 1000) },
  });
  const syncResponse = Promise.withResolvers();
  const syncStarted = Promise.withResolvers();
  const saveFirst = syncFeaturedRepositories(prisma, {
    ...github,
    async getRepository() {
      syncStarted.resolve();
      return syncResponse.promise;
    },
  });
  await syncStarted.promise;
  try {
    assert.equal((await user.mutate("put", savePath, { repositoryIds: ["2"] })).status, 200);
  } finally {
    syncResponse.resolve(null);
  }
  await saveFirst;
  assert.deepEqual(await cards(), []);

  assert.equal((await user.mutate("delete", path)).status, 204);
  assert.deepEqual(await cards(), []);
  assert.match((await callback(other, await start(other))).headers.location, /github=connected$/);
  const newSettings = await request(app).get(path).set("Cookie", other.session);
  assert.deepEqual(newSettings.body.data.selections, []);
});

test("withdrawal blocks active members and releases identifiers only after cleanup", {
  skip: !process.env.PJOIN_TEST_DATABASE_URL && "Set PJOIN_TEST_DATABASE_URL to a migrated test database",
}, async (context) => {
  const { purgeWithdrawnAccounts } = await import("./auth/withdrawal.js");
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }),
  });
  context.after(() => prisma.$disconnect());
  const tag = randomBytes(6).toString("hex");
  const identity = { loginId: `t_${tag}`, email: `${tag}@example.test`, nickname: `Test${tag}` };
  const google = { providerUserId: tag, name: "Withdrawal test", email: `google-${tag}@example.test` };
  const password = "withdrawal-test-password";
  const owner = await prisma.user.create({
    data: {
      ...identity,
      passwordHash: await hashPassword(password),
      externalAccounts: { create: { provider: "GOOGLE", providerUserId: tag } },
    },
  });
  const member = await prisma.user.create({ data: { nickname: `Other${tag}` } });
  const userIds = [owner.id, member.id];
  const project = await prisma.project.create({
    data: {
      title: "Withdrawal test", description: "Withdrawal test", lifecycleStatus: "active",
      ownerId: owner.id, projectMembers: { create: [{ userId: owner.id, joinedAt: new Date() }, { userId: member.id, joinedAt: new Date() }] },
    },
  });
  context.after(async () => {
    const cleanup = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }),
    });
    try {
      await cleanup.project.delete({ where: { id: project.id } });
      await cleanup.userExternalAccount.deleteMany({ where: { userId: { in: userIds } } });
      await cleanup.session.deleteMany({ where: { userId: { in: userIds } } });
      await cleanup.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await cleanup.$disconnect();
    }
  });
  await prisma.like.create({ data: { userId: owner.id, projectId: project.id } });

  const soloProject = await prisma.project.create({ data: {
    title: "Solo withdrawal", description: "Solo", lifecycleStatus: "active", ownerId: owner.id,
    projectMembers: { create: { userId: owner.id, joinedAt: new Date() } },
  } });
  context.after(async () => {
    const cleanup = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }) });
    try { await cleanup.project.deleteMany({ where: { id: soloProject.id } }); }
    finally { await cleanup.$disconnect(); }
  });

  const { createSession } = await import("./auth/session.js");
  const firstSession = await createSession(prisma, owner);
  const secondSession = await createSession(prisma, owner);
  const memberSession = await createSession(prisma, member);
  const storage = new MemoryObjectStorage();
  const app = createApp({ prisma, storage });
  async function authenticatedRequest(session) {
    const sessionPair = `pjoin_session=${session.id}`;
    const csrf = await request(app).get("/api/auth/csrf-token").set("Cookie", sessionPair);
    return {
      get(path) {
        return request(app).get(path).set("Cookie", sessionPair);
      },
      mutate(method, path) {
        return request(app)[method](path).set("Origin", ORIGIN)
          .set("Cookie", `${sessionPair}; ${cookiePair(csrf.headers["set-cookie"], "pjoin_csrf")}`)
          .set("X-CSRF-Token", csrf.body.data.csrfToken);
      },
    };
  }

  const ownerClient = await authenticatedRequest(firstSession);
  const memberClient = await authenticatedRequest(memberSession);
  const membershipPath = `/api/projects/${project.id}/membership`;
  const ownerPath = `/api/projects/${project.id}/owner`;
  const leavePath = `/api/projects/${project.id}/members/me`;
  const settings = await ownerClient.get(membershipPath).expect(200);
  assert.equal(settings.headers["cache-control"], "private, no-store");
  await memberClient.mutate("put", ownerPath).send({ newOwnerId: owner.id })
    .expect(403).expect(({ body }) => assert.equal(body.error.code, "FORBIDDEN"));

  const blockers = await ownerClient.get("/api/auth/withdrawal").expect(200);
  assert.equal(blockers.body.data.blockers.find(({ id }) => id === project.id).action, "transfer");
  assert.equal(blockers.body.data.blockers.find(({ id }) => id === soloProject.id).action, "delete");
  await ownerClient.mutate("post", "/api/auth/withdrawal").expect(409)
    .expect(({ body }) => assert.equal(body.error.code, "WITHDRAWAL_BLOCKED"));
  await ownerClient.mutate("delete", leavePath).expect(409);
  await ownerClient.mutate("put", ownerPath).send({ newOwnerId: randomUUID() }).expect(404);
  const transfer = await ownerClient.mutate("put", ownerPath).send({ newOwnerId: member.id }).expect(200);
  assert.equal(transfer.body.data.id, project.id);
  assert.equal(transfer.body.data.ownerId, member.id);
  await ownerClient.mutate("post", "/api/auth/withdrawal").expect(409)
    .expect(({ body }) => assert.equal(body.data.blockers.find(({ id }) => id === project.id).action, "leave"));
  await ownerClient.mutate("delete", leavePath).expect(204);
  const withdrawals = await Promise.all([
    ownerClient.mutate("post", "/api/auth/withdrawal").send({ deleteProjectIds: [soloProject.id] }),
    ownerClient.mutate("post", "/api/auth/withdrawal").send({ deleteProjectIds: [soloProject.id] }),
  ]);
  assert.deepEqual(withdrawals.map(({ status }) => status).sort(), [204, 401]);
  assert.equal(withdrawals.find(({ status }) => status === 204).headers["set-cookie"], undefined);
  assert.equal(await prisma.project.findUnique({ where: { id: soloProject.id } }), null);
  await request(app).get("/api/auth/me").set("Cookie", `pjoin_session=${secondSession.id}`).expect(401);
  assert.equal(await prisma.session.count({ where: { userId: owner.id } }), 0);

  const { login, googleLogin } = await import("./auth/service.js");
  await assert.rejects(login(prisma, { loginId: identity.loginId, password }), { code: "INVALID_CREDENTIALS" });
  await assert.rejects(googleLogin(prisma, google), { code: "GOOGLE_ACCOUNT_WITHDRAWN" });

  const withdrawn = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  const cutoff = withdrawn.withdrawnAt.getTime() + 30 * 24 * 60 * 60 * 1000;
  const avatarKey = `users/${owner.id}/avatars/${owner.id}.webp`;
  await prisma.user.update({ where: { id: owner.id }, data: { profileImageKey: avatarKey } });
  await storage.put(avatarKey, Buffer.from("avatar"));
  await purgeWithdrawnAccounts(prisma, storage, new Date(cutoff - 1));
  await assert.rejects(prisma.user.create({ data: identity }), { code: "P2002" });
  const unavailableStorage = { async delete() { throw new Error("Storage unavailable"); } };
  await assert.rejects(purgeWithdrawnAccounts(prisma, unavailableStorage, new Date(cutoff)), AggregateError);
  const purged = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  assert.equal(purged.profileImageKey, null);
  assert.equal(purged.pendingAvatarDeletionKey, avatarKey);
  assert.equal(storage.objects.has(avatarKey), true);
  const replacement = await prisma.user.create({ data: identity });
  userIds.push(replacement.id);
  assert.notEqual(replacement.id, owner.id);
  const googleReplacement = (await googleLogin(prisma, google)).user;
  userIds.push(googleReplacement.id);
  assert.notEqual(googleReplacement.id, owner.id);
  assert.deepEqual(
    await prisma.like.findMany({ where: { projectId: project.id }, select: { userId: true } }),
    [{ userId: owner.id }],
  );
  await purgeWithdrawnAccounts(prisma, storage, new Date(cutoff + 1));
  assert.equal(storage.objects.has(avatarKey), false);
  const retried = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  assert.equal(retried.pendingAvatarDeletionKey, null);
  assert.equal(retried.personalDataPurgedAt.getTime(), cutoff);
});
