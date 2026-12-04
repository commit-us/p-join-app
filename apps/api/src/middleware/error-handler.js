import { ApiError, INTERNAL_SERVER_ERROR } from "../errors.js";

export function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  if (!(error instanceof ApiError)) {
    console.error("처리되지 않은 API 오류", { status: 500, code: INTERNAL_SERVER_ERROR });
  }

  const apiError = error instanceof ApiError
    ? error
    : ApiError.fromCode(INTERNAL_SERVER_ERROR);
  const body = { code: apiError.code, message: apiError.message };
  if (typeof apiError.field === "string") body.field = apiError.field;

  return response.status(apiError.status).json({ error: body });
}
