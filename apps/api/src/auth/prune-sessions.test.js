import assert from "node:assert/strict";
import test from "node:test";
import { pruneExpiredSessions } from "./prune-sessions.js";

test("prunes sessions past either absolute or idle expiry", async () => {
  let query;
  const prisma = {
    session: { deleteMany: async (input) => { query = input; return { count: 2 }; } },
  };
  const now = new Date("2026-12-03T12:00:00.000Z");
  const result = await pruneExpiredSessions(prisma, now);
  assert.equal(result.count, 2);
  assert.deepEqual(query.where.OR, [
    { expiresAt: { lte: now } },
    { lastActivityAt: { lte: new Date("2026-12-02T12:00:00.000Z") } },
  ]);
});
