export class AppError extends Error {
  constructor(status, code, message, options) {
    super(message ?? code, options?.cause ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.field = options?.field;
  }
}

export function sendError(response, error) {
  const isPublicError = Number.isInteger(error?.status);
  const status = isPublicError ? error.status : 500;
  const code = isPublicError && typeof error?.code === "string"
    ? error.code : "INTERNAL_SERVER_ERROR";
  const message = isPublicError
    ? error?.publicMessage ?? error?.message ?? "요청을 처리할 수 없습니다."
    : "요청을 처리할 수 없습니다.";
  const body = { code, message };
  if (isPublicError && typeof error.field === "string") body.field = error.field;
  response.status(status).json({ error: body });
}

export function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}
