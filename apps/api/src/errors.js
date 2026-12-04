export const INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR";

// Keep the HTTP status tied to the code defined in the API reference.
const API_ERRORS = Object.freeze({
  INVALID_INPUT: { status: 400 },
  INVALID_PROJECT_ID: { status: 400, message: "프로젝트 ID 형식이 올바르지 않습니다." },
  INVALID_LIMIT: { status: 400 },
  INVALID_CURSOR: { status: 400 },
  INVALID_FILE: { status: 400 },
  UNAUTHENTICATED: { status: 401, message: "로그인이 필요합니다." },
  FORBIDDEN: { status: 403, message: "접근 권한이 없습니다." },
  PROJECT_NOT_FOUND: { status: 404, message: "프로젝트를 찾을 수 없습니다." },
  FILE_TOO_LARGE: { status: 413 },
  STORAGE_UNAVAILABLE: { status: 503 },
  SERVICE_UNAVAILABLE: { status: 503 },
  NOT_FOUND: { status: 404, message: "요청한 API 경로를 찾을 수 없습니다." },
  [INTERNAL_SERVER_ERROR]: { status: 500, message: "서버에서 오류가 발생했습니다." },
});

export class ApiError extends Error {
  static fromCode(code, message, options) {
    if (!Object.hasOwn(API_ERRORS, code)) {
      throw new TypeError(`Unknown API error code: ${code}`);
    }

    const { status, message: defaultMessage } = API_ERRORS[code];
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
  }
}
