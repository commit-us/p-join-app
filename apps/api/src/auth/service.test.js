import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword } from "./password.js";
import { login, signup } from "./service.js";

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
        findUnique: async (input) => { query = input; return user; },
        updateMany: async () => ({ count: 0 }),
      },
      session: { create: async ({ data }) => data },
    };
    const result = await login(prisma, { loginId: identifier, password: validInput.password });
    assert.equal(result.user.id, user.id);
    assert.deepEqual(query.where, expectedWhere);
  }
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
    (error) => error.status === 503 && error.code === "SERVICE_UNAVAILABLE",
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
