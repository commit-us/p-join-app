import { AppError } from "../http/errors.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function allowedOrigins() {
  return new Set(
    (process.env.FRONTEND_ORIGINS || "http://localhost:3000")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

export function corsAndOrigin(request, response, next) {
  const origin = request.get("origin");
  const allowed = allowedOrigins();
  if (origin && allowed.has(origin)) {
    response.set("Access-Control-Allow-Origin", origin);
    response.set("Access-Control-Allow-Credentials", "true");
    response.set("Vary", "Origin");
  }

  if (request.method === "OPTIONS") {
    if (!origin || !allowed.has(origin)) {
      return next(new AppError(403, "INVALID_ORIGIN", "허용되지 않은 요청 출처입니다."));
    }
    response.set("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
    response.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    return response.status(204).end();
  }

  if (MUTATING_METHODS.has(request.method) && (!origin || !allowed.has(origin))) {
    return next(new AppError(403, "INVALID_ORIGIN", "허용되지 않은 요청 출처입니다."));
  }
  return next();
}
