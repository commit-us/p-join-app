import assert from "node:assert/strict";
import test from "node:test";
import { parseCredentials, parsePasswordChange } from "./validation.js";

const validSignup = {
  loginId: "tester_1",
  password: "correct-password",
  email: "tester@example.com",
  nickname: "테스터",
};

test("signup reports the ID-specific validation message", () => {
  assert.throws(
    () => parseCredentials({ ...validSignup, loginId: "BAD ID" }, { signup: true }),
    (error) => error.code === "INVALID_INPUT" && error.field === "loginId" &&
      error.message === "ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자여야 합니다.",
  );
});

test("signup rejects null bytes for every persisted credential field", () => {
  for (const field of ["loginId", "password", "email", "nickname"]) {
    assert.throws(
      () => parseCredentials({ ...validSignup, [field]: `${validSignup[field]}\0` }, { signup: true }),
      (error) => error.code === "INVALID_INPUT" && error.field === field,
    );
  }
});

test("signup rejects malformed and oversized email values without expensive backtracking", () => {
  for (const email of [
    "a@" + ".".repeat(15000) + " ",
    "a@" + "a".repeat(321) + ".com",
  ]) {
    assert.throws(
      () => parseCredentials({ ...validSignup, email }, { signup: true }),
      (error) => error.code === "INVALID_INPUT" && error.field === "email",
    );
  }
});

test("password changes reject null bytes before persistence", () => {
  for (const field of ["currentPassword", "newPassword"]) {
    assert.throws(
      () => parsePasswordChange({ currentPassword: "current-password", newPassword: "new-password", [field]: "safe\0value" }),
      (error) => error.code === "INVALID_INPUT" && error.field === field,
    );
  }
});
