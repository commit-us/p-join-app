import assert from "node:assert/strict";
import test from "node:test";
import { readRecruitmentState } from "./recruitment.js";
import { closeRecruitment } from "../../projects/recruitment.js";

test("counts all current members including owner; null target has no limit", async () => {
  const project = { id: "p", ownerId: "owner", recruitmentTarget: 2, recruitmentManuallyClosedAt: null };
  const tx = { projectMember: { findUnique: async ({ where }) => {
    const { userId } = where.projectId_userId;
    return userId === "owner" || userId === "member" ? { userId } : null;
  }, count: async ({ where }) => { assert.deepEqual(where, { projectId: "p" }); return 2; } } };
  assert.deepEqual(await readRecruitmentState(tx, project, "applicant"), { manuallyClosed: false, capacityReached: true, alreadyMember: false });
  assert.equal((await readRecruitmentState(tx, { ...project, recruitmentTarget: null }, "applicant")).capacityReached, false);
  assert.equal((await readRecruitmentState(tx, { ...project, recruitmentClosedAt: new Date() }, "applicant")).manuallyClosed, true);
  assert.equal((await readRecruitmentState(tx, project, "member")).alreadyMember, true);
  tx.projectMember.findUnique = async () => null;
  await assert.rejects(readRecruitmentState(tx, project, "applicant"), { code: "PROJECT_MEMBERSHIP_INCONSISTENT" });
});

test("manual close is owner-only, idempotent, and does not change lifecycle", async () => {
  const id = "10000000-0000-4000-8000-000000000001";
  const project = { id, ownerId: "owner", recruitmentManuallyClosedAt: null };
  let writes = 0;
  const tx = { project: { findUnique: async () => project, update: async ({ data }) => {
    assert.deepEqual(Object.keys(data), ["recruitmentClosedAt", "recruitmentManuallyClosedAt"]);
    assert.equal(data.recruitmentClosedAt, data.recruitmentManuallyClosedAt);
    Object.assign(project, data);
    writes++;
  } } };
  const db = { $transaction: async (fn, options) => { assert.equal(options.isolationLevel, "Serializable"); return fn(tx); } };
  await assert.rejects(closeRecruitment(db, "outsider", id), { code: "FORBIDDEN" });
  const first = await closeRecruitment(db, "owner", id);
  assert.deepEqual(await closeRecruitment(db, "owner", id), first);
  assert.equal(writes, 1);
});
