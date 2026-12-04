import { ApiError, INTERNAL_SERVER_ERROR } from "../errors.js";

export function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  const apiError = error instanceof ApiError
    ? error
    : ApiError.fromCode(INTERNAL_SERVER_ERROR);

  if (apiError.status >= 500 && apiError.status < 600) {
    console.error("API 서버 오류", { status: apiError.status, code: apiError.code });
  }

  const body = { code: apiError.code, message: apiError.message };
  if (typeof apiError.field === "string") body.field = apiError.field;

  return response.status(apiError.status).json({ error: body });
}
