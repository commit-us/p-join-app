import assert from "node:assert/strict";
import test from "node:test";
import { notifyRejectedApplications } from "./application-events.js";

test("bulk rejections insert all notifications once with duplicate protection", async () => {
  const calls = [];
  const tx = { notification: { createMany: async input => calls.push(input) } };
  const now = new Date("2026-12-15T00:00:00Z");
  const applications = Array.from({ length: 100 }, (_, index) => ({ id: `app-${index}`, applicantId: `user-${index}` }));
  await notifyRejectedApplications(tx, applications, { title: "PJOIN" }, "owner", now);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.length, 100);
  assert.equal(calls[0].skipDuplicates, true);
  assert.equal(calls[0].data[0].eventId, "app-0:rejected");
  assert.equal(calls[0].data[0].message, "PJOIN 지원이 거절되었습니다.");
  assert.equal(calls[0].data[0].expiresAt.getTime(), now.getTime() + 30 * 86_400_000);
  await notifyRejectedApplications(tx, [], { title: "PJOIN" }, "owner", now);
  assert.equal(calls.length, 1);
});
