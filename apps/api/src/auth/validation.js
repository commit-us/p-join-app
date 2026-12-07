import { ApiError } from "../errors.js";
import { AUTH_MESSAGES, AUTH_RULES, hasNullByte, textLength } from "@pjoin/auth-contract";


export function parseCredentials(input, { signup = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw ApiError.fromCode("INVALID_INPUT", "입력값을 확인해 주세요.");
  }
  const expected = signup
    ? new Set(["loginId", "password", "email", "nickname"])
    : new Set(["loginId", "password"]);
  const unsupported = Object.keys(input).find((field) => !expected.has(field));
  const missing = [...expected].find((field) => !Object.hasOwn(input, field));
  if (unsupported || missing) {
    throw ApiError.fromCode("INVALID_INPUT", "입력값을 확인해 주세요.", {
      field: unsupported ?? missing,
    });
  }
  const loginId = typeof input.loginId === "string" ? input.loginId.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (hasNullByte(loginId)) {
    throw ApiError.fromCode("INVALID_INPUT", "ID 입력값을 확인해 주세요.", { field: "loginId" });
  }
  if (hasNullByte(password)) {
    throw ApiError.fromCode("INVALID_INPUT", "비밀번호 입력값을 확인해 주세요.", { field: "password" });
  }
  const validLogin = signup
    ? textLength(loginId) >= AUTH_RULES.loginId.minLength &&
      textLength(loginId) <= AUTH_RULES.loginId.maxLength && AUTH_RULES.loginId.pattern.test(loginId)
    : (textLength(loginId) >= AUTH_RULES.loginId.minLength &&
      textLength(loginId) <= AUTH_RULES.loginId.maxLength &&
      AUTH_RULES.loginId.pattern.test(loginId.toLowerCase())) ||
      (textLength(loginId) <= AUTH_RULES.email.maxLength && AUTH_RULES.email.pattern.test(loginId));
  if (!validLogin) {
    const message = signup ? AUTH_MESSAGES.signupLoginId : AUTH_MESSAGES.loginIdentifier;
    throw ApiError.fromCode("INVALID_INPUT", message, { field: "loginId" });
  }
  if (textLength(password) < AUTH_RULES.password.minLength || textLength(password) > AUTH_RULES.password.maxLength) {
    throw ApiError.fromCode("INVALID_INPUT", AUTH_MESSAGES.password, { field: "password" });
  }
  if (!signup) {
    const identifierField = AUTH_RULES.email.pattern.test(loginId) ? "email" : "loginId";
    return {
      identifier: identifierField === "loginId" ? loginId.toLowerCase() : loginId,
      identifierField,
      password,
    };
  }

  const email = typeof input.email === "string" ? input.email.trim() : "";
  const nickname = typeof input.nickname === "string" ? input.nickname.trim() : "";
  if (hasNullByte(email)) {
    throw ApiError.fromCode("INVALID_INPUT", "이메일 입력값을 확인해 주세요.", { field: "email" });
  }
  if (textLength(email) > AUTH_RULES.email.maxLength || !AUTH_RULES.email.pattern.test(email)) {
    throw ApiError.fromCode("INVALID_INPUT", AUTH_MESSAGES.email, { field: "email" });
  }
  if (hasNullByte(nickname)) {
    throw ApiError.fromCode("INVALID_INPUT", "닉네임 입력값을 확인해 주세요.", { field: "nickname" });
  }
  if (textLength(nickname) < AUTH_RULES.nickname.minLength || textLength(nickname) > AUTH_RULES.nickname.maxLength) {
    throw ApiError.fromCode("INVALID_INPUT", AUTH_MESSAGES.nickname, { field: "nickname" });
  }
  return { loginId, password, email, nickname };
}

export function parsePasswordChange(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw ApiError.fromCode("INVALID_INPUT", "비밀번호 입력값을 확인해 주세요.");
  }
  const expected = new Set(["currentPassword", "newPassword"]);
  const unsupported = Object.keys(input).find((field) => !expected.has(field));
  const missing = [...expected].find((field) => !Object.hasOwn(input, field));
  if (unsupported || missing) {
    throw ApiError.fromCode("INVALID_INPUT", "비밀번호 입력값을 확인해 주세요.", {
      field: unsupported ?? missing,
    });
  }
  if (typeof input.currentPassword !== "string") {
    throw ApiError.fromCode("INVALID_INPUT", "현재 비밀번호를 확인해 주세요.", {
      field: "currentPassword",
    });
  }
  if (typeof input.newPassword !== "string") {
    throw ApiError.fromCode("INVALID_INPUT", "새 비밀번호를 확인해 주세요.", {
      field: "newPassword",
    });
  }
  if (hasNullByte(input.currentPassword)) {
    throw ApiError.fromCode("INVALID_INPUT", "현재 비밀번호를 확인해 주세요.", {
      field: "currentPassword",
    });
  }
  if (hasNullByte(input.newPassword)) {
    throw ApiError.fromCode("INVALID_INPUT", "새 비밀번호를 확인해 주세요.", {
      field: "newPassword",
    });
  }
  const newLength = textLength(input.newPassword);
  if (newLength < 8 || newLength > 128) {
    throw ApiError.fromCode("INVALID_INPUT", "새 비밀번호는 8~128자여야 합니다.", { field: "newPassword" });
  }
  return input;
}
