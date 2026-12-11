import assert from "node:assert/strict";
import test from "node:test";
import { readRecruitmentState } from "./recruitment.js";
import { closeRecruitment } from "../../projects/recruitment.js";

test("counts all current members including owner; null target has no limit", async () => {
  const project = { id: "p", ownerId: "owner", recruitmentTarget: 2, recruitmentManuallyClosedAt: null };
  const tx = { projectMember: { findUnique: async ({ where }) => {
    assert.equal(where.projectId_userId.userId, "owner"); return { userId: "owner" };
  }, count: async ({ where }) => { assert.deepEqual(where, { projectId: "p" }); return 2; } } };
  assert.deepEqual(await readRecruitmentState(tx, project), { manuallyClosed: false, capacityReached: true });
  assert.equal((await readRecruitmentState(tx, { ...project, recruitmentTarget: null })).capacityReached, false);
  assert.equal((await readRecruitmentState(tx, { ...project, recruitmentManuallyClosedAt: new Date() })).manuallyClosed, true);
  tx.projectMember.findUnique = async () => null;
  await assert.rejects(readRecruitmentState(tx, project), { code: "PROJECT_MEMBERSHIP_INCONSISTENT" });
});

test("manual close is owner-only, idempotent, and does not change lifecycle", async () => {
  const id = "10000000-0000-4000-8000-000000000001";
  const project = { id, ownerId: "owner", recruitmentManuallyClosedAt: null };
  let writes = 0;
  const tx = { project: { findUnique: async () => project, update: async ({ data }) => {
    assert.deepEqual(Object.keys(data), ["recruitmentManuallyClosedAt"]);
    project.recruitmentManuallyClosedAt = data.recruitmentManuallyClosedAt; writes++;
  } } };
  const db = { $transaction: async (fn, options) => { assert.equal(options.isolationLevel, "Serializable"); return fn(tx); } };
  await assert.rejects(closeRecruitment(db, "outsider", id), { code: "FORBIDDEN" });
  const first = await closeRecruitment(db, "owner", id);
  assert.deepEqual(await closeRecruitment(db, "owner", id), first);
  assert.equal(writes, 1);
});
