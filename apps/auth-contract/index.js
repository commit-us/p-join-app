export const GOOGLE_SESSION_CHANGE_PARAM = "pjoinGoogleSignedIn";

export const AUTH_RULES = Object.freeze({
  loginId: Object.freeze({ minLength: 4, maxLength: 20, pattern: /^[a-z0-9_]+$/ }),
  password: Object.freeze({ minLength: 8, maxLength: 128 }),
  email: Object.freeze({ maxLength: 320, pattern: /^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]+$/ }),
  nickname: Object.freeze({ minLength: 2, maxLength: 20 }),
});

export const AUTH_MESSAGES = Object.freeze({
  invalidCredentials: "일치하는 회원 정보를 찾을 수 없어요.",
  serviceUnavailable: "일시적인 오류입니다. 잠시 후 다시 시도해 주세요.",
  signupLoginId: "ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자여야 합니다.",
  signupLoginIdClient: "ID는 영문 소문자, 숫자, 밑줄을 사용해 4~20자로 입력해 주세요.",
  loginIdentifier: "ID 또는 이메일을 확인해 주세요.",
  password: "비밀번호는 8~128자여야 합니다.",
  passwordClient: "비밀번호는 8~128자로 입력해 주세요.",
  email: "이메일 형식을 확인해 주세요.",
  nickname: "닉네임은 2~20자여야 합니다.",
  nicknameClient: "닉네임은 2~20자로 입력해 주세요.",
});

export function textLength(value) {
  return [...value].length;
}

export function hasNullByte(value) {
  return value.includes("\0");
}
