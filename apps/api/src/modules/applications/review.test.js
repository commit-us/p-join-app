import assert from "node:assert/strict";
import test from "node:test";
import { bulkRejectApplications } from "./review.js";

test("bulk reject only changes pending applications and never touches project memberships", async () => {
  const projectId = "10000000-0000-4000-8000-000000000001";
  const ownerId = "10000000-0000-4000-8000-000000000002";
  const rows = ["pending", "approved", "rejected", "cancelled"].map((status, index) => ({
    id: `10000000-0000-4000-8000-00000000001${index}`, status,
    applicantId: `10000000-0000-4000-8000-00000000002${index}`,
  }));
  const updates = [], notifications = [];
  const tx = {
    project: { findUnique: async () => ({ id: projectId, ownerId, title: "PJOIN", lifecycleStatus: "active" }) },
    projectMember: new Proxy({}, { get() { assert.fail("Bulk rejection must not access project memberships"); } }),
    application: { findMany: async () => rows, updateMany: async input => { updates.push(input); return { count: 1 }; } },
    notification: { createMany: async input => notifications.push(input) },
  };
  const db = { $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable"); return fn(tx);
  } };
  const result = await bulkRejectApplications(db, ownerId, projectId, { applicationIds: rows.map(row => row.id) });
  assert.equal(result.rejectedCount, 1);
  assert.deepEqual(result.skippedApplicationIds, rows.slice(1).map(row => row.id));
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].where, { id: { in: [rows[0].id] }, status: "pending" });
  assert.equal(updates[0].data.status, "rejected");
  assert.equal(notifications[0].data.length, 1);
  assert.equal(notifications[0].data[0].recipientId, rows[0].applicantId);
});
