import { AUTH_MESSAGES, AUTH_RULES, hasNullByte, textLength } from "@pjoin/auth-contract";
import { ApiClientError } from "../../lib/api/client";

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_BIO_LENGTH = 500;
export const MAX_WEBSITE_URL_LENGTH = 2_048;
export const ALLOWED_AVATAR_TYPES = new Set(["image/jpeg", "image/png"]);

export function profileInitial(nickname) {
  return Array.from(nickname ?? "")[0] ?? "";
}

export function isProfileTechStackList(value) {
  return Array.isArray(value) && value.every((stack) =>
    typeof stack?.techStackId === "string" && typeof stack.name === "string");
}

export function profileFromPayload(payload) {
  const profile = payload?.data;
  if (!profile || typeof profile.id !== "string" || !profile.id ||
      typeof profile.nickname !== "string" ||
      !["string", "object"].includes(typeof profile.bio) ||
      !["string", "object"].includes(typeof profile.websiteUrl) ||
      !["string", "object"].includes(typeof profile.avatarUrl)) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "프로필 응답 형식이 올바르지 않습니다.");
  }
  if ([profile.bio, profile.websiteUrl, profile.avatarUrl].some((value) => value !== null && typeof value !== "string") ||
      (profile.techStacks !== undefined && !isProfileTechStackList(profile.techStacks))) {
    throw new ApiClientError(200, "INVALID_RESPONSE", "프로필 응답 형식이 올바르지 않습니다.");
  }
  return profile;
}

export function validateProfile(values) {
  const errors = {};
  const nickname = values.nickname.trim();
  if (hasNullByte(nickname) || textLength(nickname) < AUTH_RULES.nickname.minLength ||
      textLength(nickname) > AUTH_RULES.nickname.maxLength) {
    errors.nickname = AUTH_MESSAGES.nicknameClient;
  }
  if (hasNullByte(values.bio) || textLength(values.bio.trim()) > MAX_BIO_LENGTH) {
    errors.bio = `소개글은 ${MAX_BIO_LENGTH}자 이내로 입력해 주세요.`;
  }
  const websiteUrl = values.websiteUrl.trim();
  if (textLength(websiteUrl) > MAX_WEBSITE_URL_LENGTH) {
    errors.websiteUrl = "외부 URL은 2,048자 이내로 입력해 주세요.";
    return errors;
  }
  if (websiteUrl) {
    try {
      const parsed = new URL(websiteUrl);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
    } catch {
      errors.websiteUrl = "http:// 또는 https://로 시작하는 주소를 입력해 주세요.";
    }
  }
  return errors;
}

export function validatePasswords(passwords) {
  const errors = {};
  if (!passwords.currentPassword || hasNullByte(passwords.currentPassword)) {
    errors.currentPassword = "현재 비밀번호를 입력해 주세요.";
  }
  const newLength = textLength(passwords.newPassword);
  if (hasNullByte(passwords.newPassword) || newLength < AUTH_RULES.password.minLength ||
      newLength > AUTH_RULES.password.maxLength) {
    errors.newPassword = AUTH_MESSAGES.passwordClient;
  }
  if (!passwords.confirmPassword) {
    errors.confirmPassword = "새 비밀번호를 한 번 더 입력해 주세요.";
  } else if (passwords.confirmPassword !== passwords.newPassword) {
    errors.confirmPassword = "새 비밀번호가 일치하지 않습니다.";
  }
  return errors;
}

export function requestMessage(error, fallback) {
  if (error instanceof ApiClientError &&
      (error.status >= 500 || ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(error.code))) {
    return AUTH_MESSAGES.serviceUnavailable;
  }
  return error instanceof ApiClientError ? error.message : fallback;
}
