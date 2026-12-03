import { SESSION_IDLE_TIMEOUT_MS } from "./session-policy.js";

export async function pruneExpiredSessions(prisma, now = new Date()) {
  const idleBefore = new Date(now.getTime() - SESSION_IDLE_TIMEOUT_MS);
  return prisma.session.deleteMany({
    where: {
      OR: [
        { expiresAt: { lte: now } },
        { lastActivityAt: { lte: idleBefore } },
      ],
    },
  });
}
