export const INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR";

// Keep the HTTP status tied to the code defined in the API reference.
const API_ERRORS = Object.freeze({
  INVALID_INPUT: { status: 400 },
  INVALID_PROJECT_ID: { status: 400, defaultMessage: "프로젝트 ID 형식이 올바르지 않습니다." },
  INVALID_LIMIT: { status: 400 },
  INVALID_CURSOR: { status: 400 },
  INVALID_FILE: { status: 400 },
  UNAUTHENTICATED: { status: 401, defaultMessage: "로그인이 필요합니다." },
  FORBIDDEN: { status: 403, defaultMessage: "접근 권한이 없습니다." },
  PROJECT_NOT_FOUND: { status: 404, defaultMessage: "프로젝트를 찾을 수 없습니다." },
  FILE_TOO_LARGE: { status: 413 },
  STORAGE_UNAVAILABLE: { status: 503 },
  SERVICE_UNAVAILABLE: { status: 503 },
  SIGNUP_SESSION_FAILED: { status: 503, defaultMessage: "계정은 생성되었지만 로그인 세션을 저장하지 못했습니다." },
  GITHUB_AUTH_INVALID: { status: 400, defaultMessage: "GitHub 연결 요청이 올바르지 않거나 만료되었습니다." },
  GITHUB_ACCOUNT_CONFLICT: { status: 409, defaultMessage: "이미 연결된 GitHub 계정입니다. 기존 연결을 먼저 해제해 주세요." },
  GITHUB_SELECTION_CONFLICT: { status: 409, defaultMessage: "대표 프로젝트가 변경되었습니다. 최신 선택을 확인한 뒤 다시 저장해 주세요." },
  GITHUB_NOT_CONNECTED: { status: 409, defaultMessage: "GitHub 계정을 먼저 연결해 주세요." },
  GOOGLE_AUTH_INVALID: { status: 400, defaultMessage: "Google 로그인 요청이 올바르지 않거나 만료되었습니다." },
  GOOGLE_ACCOUNT_CONFLICT: { status: 409, defaultMessage: "이미 다른 방식으로 가입된 이메일입니다." },
  GOOGLE_ACCOUNT_WITHDRAWN: { status: 409, defaultMessage: "탈퇴한 계정에 연결된 Google 계정입니다." },
  GOOGLE_ACCOUNT_UNAVAILABLE: { status: 409, defaultMessage: "현재 사용할 수 없는 Google 계정 연결입니다." },
  NOT_FOUND: { status: 404, defaultMessage: "요청한 API 경로를 찾을 수 없습니다." },
  [INTERNAL_SERVER_ERROR]: { status: 500, defaultMessage: "서버에서 오류가 발생했습니다." },

  INVALID_CURRENT_PASSWORD: { status: 400, defaultMessage: "현재 비밀번호가 올바르지 않습니다." },
  SAME_PASSWORD: { status: 400, defaultMessage: "현재 비밀번호와 다른 비밀번호를 사용해 주세요." },
  INVALID_CREDENTIALS: { status: 401, defaultMessage: "로그인 정보가 올바르지 않습니다." },
  INVALID_ORIGIN: { status: 403, defaultMessage: "허용되지 않은 요청 출처입니다." },
  INVALID_CSRF_TOKEN: { status: 403, defaultMessage: "CSRF 토큰이 올바르지 않습니다." },
  USER_NOT_FOUND: { status: 404, defaultMessage: "사용자를 찾을 수 없습니다." },
  DUPLICATE_ACCOUNT: { status: 409, defaultMessage: "이미 사용 중인 계정 정보입니다." },
  DUPLICATE_NICKNAME: { status: 409, defaultMessage: "이미 사용 중인 닉네임입니다." },
  PASSWORD_CHANGED: { status: 409, defaultMessage: "비밀번호가 이미 변경되었습니다. 다시 로그인해 주세요." },

  INVALID_PROJECT_INPUT: { status: 400, defaultMessage: "프로젝트 입력 항목을 확인해 주세요." },
  INVALID_TECH_STACK: { status: 400, defaultMessage: "선택한 기술 스택을 확인해 주세요." },
  INVALID_PAGINATION: { status: 400, defaultMessage: "프로젝트 목록 조회 조건을 확인해 주세요." },
  INVALID_STATUS: { status: 400, defaultMessage: "프로젝트 상태값을 확인해 주세요." },
  INVALID_STATUS_TRANSITION: { status: 409, defaultMessage: "현재 상태에서는 요청한 상태로 변경할 수 없습니다." },
  DELETE_CONFLICT: { status: 409, defaultMessage: "현재 프로젝트를 삭제할 수 없습니다." },
  INVALID_SEARCH_QUERY: { status: 400, defaultMessage: "search는 문자열이어야 합니다." },
});

export class ApiError extends Error {
  static fromCode(code, message, options) {
    if (!Object.hasOwn(API_ERRORS, code)) {
      throw new TypeError(`Unknown API error code: ${code}`);
    }

    const { status, defaultMessage } = API_ERRORS[code];
    const responseMessage = message ?? defaultMessage;
    if (responseMessage === undefined) {
      throw new TypeError(`A message is required for API error code: ${code}`);
    }

    return new ApiError(status, code, responseMessage, options);
  }

  constructor(status, code, message, options) {
    super(message, options);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.field = options?.field;
  }
}
