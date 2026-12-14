import assert from "node:assert/strict";
import test from "node:test";
import { withdrawalBlockers, withdraw } from "./withdrawal.js";

test("withdrawal deletes confirmed solo projects in the same transaction", async () => {
  const projects = [
    { id: "solo", title: "Solo", ownerId: "owner", projectMembers: [] },
  ];
  const actions = [];
  const tx = {
    user: {
      findUnique: async () => ({ status: "ACTIVE" }),
      updateMany: async () => { actions.push("withdraw"); return { count: 1 }; },
    },
    project: {
      findMany: async () => projects,
      deleteMany: async ({ where }) => { actions.push(where.id.in); return { count: 1 }; },
    },
    session: { deleteMany: async () => actions.push("sessions") },
    notification: { updateMany: async () => ({ count: 0 }) },
  };
  const prisma = { ...tx, $transaction: async (fn) => fn(tx) };
  assert.deepEqual(await withdrawalBlockers(prisma, "owner"), [
    { id: "solo", title: "Solo", action: "delete" },
  ]);
  await assert.rejects(() => withdraw(prisma, "owner"), (error) => error.code === "WITHDRAWAL_CHANGED");
  assert.deepEqual(actions, []);
  assert.deepEqual(await withdraw(prisma, "owner", ["solo"]), []);
  assert.deepEqual(actions, [["solo"], "withdraw", "sessions"]);
});

test("projects with another active member still require transfer", async () => {
  const prisma = { project: { findMany: async () => [
    { id: "team", title: "Team", ownerId: "owner", projectMembers: [{ userId: "member" }] },
  ] } };
  assert.deepEqual(await withdrawalBlockers(prisma, "owner"), [
    { id: "team", title: "Team", action: "transfer" },
  ]);
});
