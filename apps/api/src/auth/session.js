import { randomUUID } from "node:crypto";
import { AppError } from "../http/errors.js";
import { calculateSessionExpiresAt, isSessionValid } from "./session-policy.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createSessionData(user, now = new Date()) {
  return {
    id: randomUUID(),
    userId: user.id,
    authVersion: user.authVersion,
    loginAt: now,
    lastActivityAt: now,
    expiresAt: calculateSessionExpiresAt(now),
  };
}

export async function createSession(prisma, user, now = new Date()) {
  try {
    return await prisma.session.create({ data: createSessionData(user, now) });
  } catch (error) {
    throw new AppError(503, "SERVICE_UNAVAILABLE", "세션을 저장할 수 없습니다.", { cause: error });
  }
}

export async function loadSession(prisma, sessionId, now = new Date()) {
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  let session;
  try {
    session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });
  } catch (error) {
    throw new AppError(503, "SERVICE_UNAVAILABLE", "세션을 확인할 수 없습니다.", { cause: error });
  }
  if (!session || session.user.status !== "ACTIVE" ||
      !isSessionValid({ session, userAuthVersion: session.user.authVersion, now })) {
    return null;
  }
  return session;
}

export async function touchSession(prisma, sessionId, now = new Date()) {
  try {
    const result = await prisma.session.updateMany({
      where: { id: sessionId, expiresAt: { gt: now } },
      data: { lastActivityAt: now },
    });
    if (result.count !== 1) throw new Error("session disappeared");
  } catch (error) {
    throw new AppError(503, "SERVICE_UNAVAILABLE", "세션을 갱신할 수 없습니다.", { cause: error });
  }
}

// A business mutation may already be committed when activity refresh runs.
// Never turn that successful mutation into a retryable failure response.
export async function touchSessionAfterCommit(prisma, sessionId, now = new Date()) {
  try {
    await touchSession(prisma, sessionId, now);
  } catch (error) {
    console.error("Failed to refresh session activity after committed mutation", {
      code: error.code,
      cause: error.cause,
    });
  }
}

export async function destroySession(prisma, sessionId) {
  try {
    await prisma.session.deleteMany({ where: { id: sessionId } });
  } catch (error) {
    throw new AppError(503, "SERVICE_UNAVAILABLE", "세션을 종료할 수 없습니다.", { cause: error });
  }
}
