import { Buffer } from "node:buffer";
import { touchSessionAfterCommit } from "../../auth/session.js";
import { ApiError } from "../../errors.js";
import {
  getPrisma,
  uuidPattern,
} from "../../middleware/reaction-request.js";
import { rethrowRegistrationError } from "../projects/reaction-project.js";
import { listBookmarks } from "./service.js";

function parseLimit(value) {
  if (value === undefined) return 6;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;

  const limit = Number(value);
  return limit >= 1 && limit <= 50 ? limit : null;
}

function parseCursor(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]+$/.test(value)) return null;

  try {
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) return null;

    const cursor = JSON.parse(bytes.toString("utf8"));
    if (typeof cursor?.projectId !== "string" || !uuidPattern.test(cursor.projectId)) return null;
    if (typeof cursor.createdAt !== "string") return null;

    const createdAt = new Date(cursor.createdAt);
    if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== cursor.createdAt) return null;

    return { projectId: cursor.projectId, createdAt };
  } catch {
    return null;
  }
}

export async function register(request, response) {
  const prisma = getPrisma(request);
  const { authenticatedUserId: userId } = response.locals;
  const { projectId } = request.params;
  const { count } = await prisma.bookmark.createMany({
    data: { userId, projectId },
    skipDuplicates: true,
  }).catch((error) => rethrowRegistrationError(prisma, projectId, error));

  await touchSessionAfterCommit(prisma, request.auth.sessionId);

  return response.status(count > 0 ? 201 : 200).json({ data: { isBookmarked: true } });
}

export async function remove(request, response) {
  const prisma = getPrisma(request);
  const { authenticatedUserId: userId } = response.locals;
  const { projectId } = request.params;
  await prisma.bookmark.deleteMany({ where: { userId, projectId } });

  await touchSessionAfterCommit(prisma, request.auth.sessionId);

  return response.json({ data: { isBookmarked: false } });
}

export async function list(request, response) {
  const { limit: rawLimit, cursor: rawCursor } = request.query;
  const limit = parseLimit(rawLimit);
  if (limit === null) {
    throw ApiError.fromCode("INVALID_LIMIT", "limit은 1 이상 50 이하의 정수여야 합니다.");
  }

  const cursor = rawCursor === undefined ? null : parseCursor(rawCursor);
  if (rawCursor !== undefined && !cursor) {
    throw ApiError.fromCode("INVALID_CURSOR", "유효하지 않은 커서입니다.");
  }

  const { authenticatedUserId: userId } = response.locals;
  const prisma = getPrisma(request);
  const { items, nextCursor } = await listBookmarks(prisma, { userId, limit, cursor });

  response.set("Cache-Control", "private, no-store");
  return response.json({ data: items, meta: { nextCursor } });
}
