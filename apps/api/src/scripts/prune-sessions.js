import { prisma } from "../db/client.js";
import { pruneExpiredSessions } from "../auth/prune-sessions.js";

try {
  const result = await pruneExpiredSessions(prisma);
  console.log(`Pruned ${result.count} expired sessions`);
} finally {
  await prisma.$disconnect();
}
