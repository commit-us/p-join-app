import assert from "node:assert/strict";
import test from "node:test";
import { sessionMiddleware } from "./middleware.js";
import { loadSession, touchSessionAfterCommit } from "./session.js";

test("treats a malformed session cookie value as unauthenticated without querying storage", async () => {
  const prisma = {
    session: { findUnique: async () => assert.fail("must not query session storage") },
  };
  assert.equal(await loadSession(prisma, "not-a-uuid"), null);
});

test("reports session storage failures separately from an absent session", async () => {
  const prisma = {
    session: { findUnique: async () => { throw new Error("database unavailable"); } },
  };
  await assert.rejects(
    () => loadSession(prisma, "00000000-0000-4000-8000-000000000001"),
    (error) => error.status === 503 && error.code === "SERVICE_UNAVAILABLE",
  );
});

test("a request with an old session does not expire the browser's current cookie", async () => {
  const readSession = sessionMiddleware({ session: { findUnique: async () => null } });
  const request = { headers: { cookie: "pjoin_session=00000000-0000-4000-8000-000000000001" } };
  const response = { clearCookie: () => assert.fail("an old response must not clear a newer session cookie") };
  let continued = false;

  await readSession(request, response, (error) => {
    assert.ifError(error);
    continued = true;
  });

  assert.equal(continued, true);
  assert.equal(request.auth, undefined);
});

test("does not turn a committed mutation into a failure when activity refresh fails", async (context) => {
  const originalError = console.error;
  let logged;
  console.error = (...values) => { logged = values; };
  context.after(() => { console.error = originalError; });
  const prisma = {
    session: { updateMany: async () => { throw new Error("database unavailable"); } },
  };
  await assert.doesNotReject(() => touchSessionAfterCommit(
    prisma,
    "00000000-0000-4000-8000-000000000001",
  ));
  assert.equal(logged[0], "Failed to refresh session activity after committed mutation");
  assert.equal(logged[1].code, "SERVICE_UNAVAILABLE");
});
