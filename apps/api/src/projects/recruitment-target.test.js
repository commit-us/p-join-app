import assert from "node:assert/strict";
import test from "node:test";
import { updateOwnedProject } from "./service.js";

const projectId = "10000000-0000-4000-8000-000000000001";
const ownerId = "10000000-0000-4000-8000-000000000002";

function fixture(memberCount = 4) {
  const current = { id: projectId, ownerId, lifecycleStatus: "active", recruitmentTarget: 5,
    recruitmentClosedAt: null, recruitmentEndDate: null, projectStartDate: null, projectEndDate: null, projectTechStacks: [] };
  const writes = [];
  const tx = { project: { findUnique: async () => current, update: async ({ data }) => {
    writes.push(data);
    return { ...current, ...data, projectTechStacks: [] };
  } }, projectMember: { count: async ({ where }) => {
    assert.deepEqual(where, { projectId });
    return memberCount;
  } } };
  const db = { $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return fn(tx);
  } };
  return { db, tx, writes, current };
}

test("4/5 cannot become 4/3 and rejection performs no update", async () => {
  const { db, writes } = fixture();
  await assert.rejects(updateOwnedProject(db, ownerId, projectId, { recruitmentTarget: 3 }), {
    status: 409, code: "RECRUITMENT_TARGET_BELOW_MEMBER_COUNT", message: "현재 참여 인원보다 모집인원은 적을 수 없습니다.",
  });
  assert.equal(writes.length, 0);
});

test("4/5 can become 4/4 and immediately closes recruitment", async () => {
  const { db } = fixture();
  const result = await updateOwnedProject(db, ownerId, projectId, { recruitmentTarget: 4 });
  assert.equal(result.recruitmentTarget, 4);
  assert.ok(result.recruitmentClosedAt instanceof Date);
});

test("4/5 can become 4/6 or unlimited without closing recruitment", async () => {
  for (const recruitmentTarget of [6, null]) {
    const { db } = fixture();
    const result = await updateOwnedProject(db, ownerId, projectId, { recruitmentTarget });
    assert.equal(result.recruitmentTarget, recruitmentTarget);
    assert.equal(result.recruitmentClosedAt, null);
  }
});

test("a concurrent approval is counted again when serializable save retries", async () => {
  const { db, tx, writes } = fixture(3);
  let attempts = 0;
  tx.projectMember.count = async () => attempts === 1 ? 3 : 4;
  db.$transaction = async fn => {
    attempts++;
    const result = await fn(tx);
    if (attempts === 1) throw Object.assign(new Error("conflict"), { code: "P2034" });
    return result;
  };
  await assert.rejects(updateOwnedProject(db, ownerId, projectId, { recruitmentTarget: 3 }), {
    code: "RECRUITMENT_TARGET_BELOW_MEMBER_COUNT",
  });
  assert.equal(attempts, 2);
  assert.equal(writes.length, 1);
});
