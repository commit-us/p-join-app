import { AppError } from "../http/errors.js";

const LOGIN_ID = /^[a-z0-9_]{4,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function length(value) {
  return [...value].length;
}

export function parseCredentials(input, { signup = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError(400, "INVALID_INPUT", "입력값을 확인해 주세요.");
  }
  const expected = signup
    ? new Set(["loginId", "password", "email", "nickname"])
    : new Set(["loginId", "password"]);
  const unsupported = Object.keys(input).find((field) => !expected.has(field));
  const missing = [...expected].find((field) => !Object.hasOwn(input, field));
  if (unsupported || missing) {
    throw new AppError(400, "INVALID_INPUT", "입력값을 확인해 주세요.", {
      field: unsupported ?? missing,
    });
  }
  const loginId = typeof input.loginId === "string" ? input.loginId.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const validLogin = signup
    ? LOGIN_ID.test(loginId)
    : LOGIN_ID.test(loginId.toLowerCase()) || EMAIL.test(loginId);
  if (!validLogin) {
    throw new AppError(400, "INVALID_INPUT", "ID 또는 이메일을 확인해 주세요.", { field: "loginId" });
  }
  if (length(password) < 8 || length(password) > 128) {
    throw new AppError(400, "INVALID_INPUT", "비밀번호는 8~128자여야 합니다.", { field: "password" });
  }
  if (!signup) {
    const identifierField = EMAIL.test(loginId) ? "email" : "loginId";
    return {
      identifier: identifierField === "loginId" ? loginId.toLowerCase() : loginId,
      identifierField,
      password,
    };
  }

  const email = typeof input.email === "string" ? input.email.trim() : "";
  const nickname = typeof input.nickname === "string" ? input.nickname.trim() : "";
  if (!EMAIL.test(email)) {
    throw new AppError(400, "INVALID_INPUT", "이메일 형식을 확인해 주세요.", { field: "email" });
  }
  if (length(nickname) < 2 || length(nickname) > 20) {
    throw new AppError(400, "INVALID_INPUT", "닉네임은 2~20자여야 합니다.", { field: "nickname" });
  }
  return { loginId, password, email, nickname };
}

export function parsePasswordChange(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError(400, "INVALID_INPUT", "비밀번호 입력값을 확인해 주세요.");
  }
  const expected = new Set(["currentPassword", "newPassword"]);
  const unsupported = Object.keys(input).find((field) => !expected.has(field));
  const missing = [...expected].find((field) => !Object.hasOwn(input, field));
  if (unsupported || missing) {
    throw new AppError(400, "INVALID_INPUT", "비밀번호 입력값을 확인해 주세요.", {
      field: unsupported ?? missing,
    });
  }
  if (typeof input.currentPassword !== "string") {
    throw new AppError(400, "INVALID_INPUT", "현재 비밀번호를 확인해 주세요.", {
      field: "currentPassword",
    });
  }
  if (typeof input.newPassword !== "string") {
    throw new AppError(400, "INVALID_INPUT", "새 비밀번호를 확인해 주세요.", {
      field: "newPassword",
    });
  }
  const newLength = length(input.newPassword);
  if (newLength < 8 || newLength > 128) {
    throw new AppError(400, "INVALID_INPUT", "새 비밀번호는 8~128자여야 합니다.", { field: "newPassword" });
  }
  return input;
}
