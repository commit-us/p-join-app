import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword } from "./password.js";
import { googleLogin, login, signup } from "./service.js";

const validInput = { loginId: "tester_1", password: "correct-password" };

test("login returns the same public failure for a missing and withdrawn account", async () => {
  const passwordHash = await hashPassword(validInput.password);
  for (const user of [null, {
    id: "00000000-0000-4000-8000-000000000001",
    loginId: validInput.loginId,
    passwordHash,
    status: "WITHDRAWN",
    authVersion: 0,
  }]) {
    const prisma = { user: { findUnique: async () => user } };
    await assert.rejects(
      () => login(prisma, validInput),
      (error) => error.status === 401 && error.code === "INVALID_CREDENTIALS" &&
        error.message === "로그인 정보가 올바르지 않습니다.",
    );
  }
});

test("login rejects a session issued from credentials invalidated during the request", async () => {
  const user = { id: "user-1", status: "ACTIVE", authVersion: 0, passwordHash: await hashPassword(validInput.password) };
  let sessionId;
  let deletedId;
  const prisma = {
    user: { findUnique: async ({ select }) => select ? { ...user, authVersion: 1 } : user },
    session: {
      create: async ({ data }) => { sessionId = data.id; return data; },
      deleteMany: async ({ where }) => { deletedId = where.id; return { count: 1 }; },
    },
  };
  await assert.rejects(login(prisma, validInput), { code: "INVALID_CREDENTIALS" });
  assert.ok(sessionId);
  assert.equal(deletedId, sessionId);
});

test("login accepts either ID or email and queries both case-insensitively", async () => {
  const passwordHash = await hashPassword(validInput.password);
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    loginId: "tester_1",
    email: "tester@example.com",
    nickname: "테스터",
    passwordHash,
    status: "ACTIVE",
    authVersion: 0,
  };
  for (const [identifier, expectedWhere] of [
    ["TESTER_1", { loginId: "tester_1" }],
    ["Tester@Example.COM", { email: "Tester@Example.COM" }],
  ]) {
    let query;
    const prisma = {
      user: {
        findUnique: async (input) => { if (!input.select) query = input; return user; },
        updateMany: async () => ({ count: 0 }),
      },
      session: { create: async ({ data }) => data },
    };
    const result = await login(prisma, { loginId: identifier, password: validInput.password });
    assert.equal(result.user.id, user.id);
    assert.deepEqual(query.where, expectedWhere);
  }
});

test("Google login reuses an active linked account and creates a session", async () => {
  const user = { id: "00000000-0000-4000-8000-000000000001", status: "ACTIVE", authVersion: 0 };
  const prisma = {
    userExternalAccount: { findUnique: async () => ({ status: "CONNECTED", user }) },
    session: { create: async ({ data }) => data },
  };
  const result = await googleLogin(prisma, { providerUserId: "google-1", email: "user@example.com" });
  assert.equal(result.user, user);
  assert.equal(result.session.userId, user.id);
});

test("Google login creates a user and external account atomically", async () => {
  let createData;
  const created = { id: "00000000-0000-4000-8000-000000000002", status: "ACTIVE", authVersion: 0 };
  const prisma = {
    userExternalAccount: { findUnique: async () => null },
    user: { findUnique: async () => null },
    $transaction: async (callback) => callback({
      user: { create: async ({ data }) => { createData = data; return created; } },
      session: { create: async ({ data }) => data },
    }),
  };
  const result = await googleLogin(prisma, {
    providerUserId: "google-2", email: "new@example.com", name: "새 사용자",
  });
  assert.equal(result.user, created);
  assert.equal(result.session.userId, created.id);
  prisma.$transaction = async (callback) => callback({
    user: { create: async () => created },
    session: { create: async () => { throw new Error("storage unavailable"); } },
  });
  await assert.rejects(() => googleLogin(prisma, {
    providerUserId: "google-2", email: "new@example.com",
  }), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(createData.email, "new@example.com");
  assert.match(createData.nickname, /^새 사용자_[0-9a-f]{12}$/);
  assert.deepEqual(createData.externalAccounts.create, { provider: "GOOGLE", providerUserId: "google-2" });
  assert.equal(Object.hasOwn(createData, "passwordHash"), false);
});

test("Google login never auto-links an existing email and blocks withdrawn links", async () => {
  const identity = { providerUserId: "google-3", email: "existing@example.com" };
  await assert.rejects(() => googleLogin({
    userExternalAccount: { findUnique: async () => null },
    user: { findUnique: async () => ({ id: "local-user" }) },
  }, identity), { code: "GOOGLE_ACCOUNT_CONFLICT" });

  await assert.rejects(() => googleLogin({
    userExternalAccount: { findUnique: async () => ({ status: "CONNECTED", user: { status: "WITHDRAWN" } }) },
  }, identity), { code: "GOOGLE_ACCOUNT_WITHDRAWN" });
});

test("Google login reuses the account created by a concurrent first login", async () => {
  const user = { id: "user", status: "ACTIVE", authVersion: 0 };
  let reads = 0;
  const result = await googleLogin({
    userExternalAccount: {
      findUnique: async () => ++reads === 1 ? null : { status: "CONNECTED", user },
    },
    user: { findUnique: async () => user },
    session: { create: async ({ data }) => data },
  }, { providerUserId: "google-race", email: "user@example.com" });
  assert.equal(result.session.userId, user.id);
});

test("Google login rejects a non-connected external account", async () => {
  await assert.rejects(() => googleLogin({
    userExternalAccount: {
      findUnique: async () => ({ status: "DISCONNECTED", user: { status: "ACTIVE" } }),
    },
  }, { providerUserId: "google-4", email: "user@example.com" }), { code: "GOOGLE_ACCOUNT_UNAVAILABLE" });
});

test("Google signup retries a generated nickname collision with another bounded candidate", async () => {
  let attempts = 0;
  const nicknames = [];
  const created = { id: "00000000-0000-4000-8000-000000000005", status: "ACTIVE", authVersion: 0 };
  const prisma = {
    userExternalAccount: { findUnique: async () => null },
    user: { findUnique: async () => null },
    $transaction: async (callback) => callback({
      user: {
        create: async ({ data }) => {
          attempts += 1;
          nicknames.push(data.nickname);
          if (attempts === 1) throw Object.assign(new Error("nickname collision"), { code: "P2002" });
          return created;
        },
      },
      session: { create: async ({ data }) => data },
    }),
  };
  await googleLogin(prisma, {
    providerUserId: "google-5",
    email: "retry@example.com",
    name: "제어\0문자가 아주 긴 Google 사용자 이름",
  });
  assert.equal(attempts, 2);
  assert.notEqual(nicknames[0], nicknames[1]);
  assert(nicknames.every((nickname) => Array.from(nickname).length <= 20 && !nickname.includes("\0")));
});

test("signup keeps the created account when session storage fails", async () => {
  let created = false;
  const prisma = {
    user: {
      create: async ({ data }) => {
        created = true;
        return { id: "00000000-0000-4000-8000-000000000001", authVersion: 0, ...data };
      },
    },
    session: { create: async () => { throw new Error("database unavailable"); } },
  };
  await assert.rejects(
    () => signup(prisma, { ...validInput, email: "tester@example.com", nickname: "테스터" }),
    (error) => error.status === 503 && error.code === "SIGNUP_SESSION_FAILED",
  );
  assert.equal(created, true);
});

test("signup uses an ID-specific validation message", async () => {
  await assert.rejects(
    () => signup({}, { ...validInput, loginId: "BAD ID", email: "tester@example.com", nickname: "테스터" }),
    (error) => error.code === "INVALID_INPUT" && error.field === "loginId" &&
      error.message === "ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자여야 합니다.",
  );
});

test("signup rejects null bytes and oversized or malformed emails as input errors", async () => {
  for (const [field, value] of [
    ["loginId", "test\0er"],
    ["password", "correct\0password"],
    ["email", "test\0@example.com"],
    ["nickname", "테\0스터"],
  ]) {
    await assert.rejects(
      () => signup({}, { ...validInput, email: "tester@example.com", nickname: "테스터", [field]: value }),
      (error) => error.status === 400 && error.code === "INVALID_INPUT" && error.field === field,
    );
  }

  await assert.rejects(
    () => signup({}, {
      ...validInput,
      email: `a@${".".repeat(15000)} `,
      nickname: "테스터",
    }),
    (error) => error.status === 400 && error.code === "INVALID_INPUT" && error.field === "email",
  );
});

test("signup reports a session failure when the previous session was concurrently removed", async () => {
  let created = false;
  const prisma = {
    user: {
      create: async ({ data }) => {
        created = true;
        return { id: "00000000-0000-4000-8000-000000000002", authVersion: 0, ...data };
      },
    },
    $transaction: async (callback) => callback({
      session: {
        deleteMany: async () => ({ count: 0 }),
        create: async () => { throw new Error("must not create a replacement session"); },
      },
    }),
  };

  await assert.rejects(
    () => signup(prisma, { ...validInput, email: "concurrent@example.com", nickname: "동시테스트" }, "previous-session"),
    (error) => error.status === 503 && error.code === "SIGNUP_SESSION_FAILED",
  );
  assert.equal(created, true);
});

test("signup identifies the field behind a unique constraint conflict", async () => {
  const prisma = {
    user: {
      create: async () => {
        throw Object.assign(new Error("unique conflict"), {
          code: "P2002",
          meta: { target: ["email"] },
        });
      },
    },
  };
  await assert.rejects(
    () => signup(prisma, {
      ...validInput,
      email: "tester@example.com",
      nickname: "테스터",
    }),
    (error) => error.code === "DUPLICATE_ACCOUNT" && error.field === "email",
  );
});

test("signup does not infer a field from an unknown constraint name", async () => {
  const prisma = {
    user: {
      create: async () => {
        throw Object.assign(new Error("unique conflict"), {
          code: "P2002",
          meta: { driverAdapterError: { cause: { constraint: { index: "other_email_index" } } } },
        });
      },
    },
  };
  await assert.rejects(
    () => signup(prisma, { ...validInput, email: "tester@example.com", nickname: "테스터" }),
    (error) => error.code === "DUPLICATE_ACCOUNT" && error.field === undefined,
  );
});
