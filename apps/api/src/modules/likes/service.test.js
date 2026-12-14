import assert from "node:assert/strict";
import test from "node:test";
import { addLike, removeLike } from "./service.js";

const identity = { userId: "visitor", projectId: "00000000-0000-4000-8000-000000000001" };

function database({ ownerId = "owner", failNotification = false } = {}) {
  const likes = new Set();
  const notifications = [];
  const key = value => `${value.userId}:${value.projectId}`;
  const tx = {
    like: {
      createMany: async ({ data }) => {
        if (likes.has(key(data))) return { count: 0 };
        likes.add(key(data));
        return { count: 1 };
      },
      count: async () => likes.size,
      deleteMany: async ({ where }) => ({ count: Number(likes.delete(key(where))) }),
    },
    project: { findUnique: async () => ({ id: identity.projectId, title: "PJOIN", ownerId }) },
    user: { findUnique: async () => ({ nickname: "지원자" }) },
    notification: { create: async ({ data }) => {
      if (failNotification) throw new Error("notification insert failed");
      notifications.push(data);
      return data;
    } },
  };
  const prisma = { ...tx, $transaction: async work => {
    if (Array.isArray(work)) return Promise.all(work);
    const previousLikes = [...likes];
    const previousNotifications = notifications.length;
    try { return await work(tx); }
    catch (error) {
      likes.clear();
      previousLikes.forEach(value => likes.add(value));
      notifications.splice(previousNotifications);
      throw error;
    }
  } };
  return { prisma, likes, notifications };
}

test("a new like notifies the owner with a project link and 30-day retention", async () => {
  const { prisma, notifications } = database();
  assert.deepEqual(await addLike(prisma, identity), { created: true, likeCount: 1 });
  assert.equal(notifications.length, 1);
  const item = notifications[0];
  assert.equal(item.recipientId, "owner");
  assert.equal(item.actorId, identity.userId);
  assert.equal(item.type, "PROJECT_LIKED");
  assert.equal(item.message, "지원자님이 PJOIN 프로젝트를 좋아합니다.");
  assert.equal(item.targetId, identity.projectId);
  assert.equal(item.targetUrl, `/project/${identity.projectId}`);
  assert.equal(item.expiresAt - item.createdAt, 30 * 86_400_000);
});

test("repeated PUT requests while liked do not create duplicate notifications", async () => {
  const { prisma, notifications } = database();
  await addLike(prisma, identity);
  assert.deepEqual(await addLike(prisma, identity), { created: false, likeCount: 1 });
  assert.equal(notifications.length, 1);
});

test("unlike followed by like creates a new event even when the previous notification was read", async () => {
  const { prisma, notifications } = database();
  await addLike(prisma, identity);
  notifications[0].readAt = new Date();
  assert.deepEqual(await removeLike(prisma, identity), { likeCount: 0 });
  assert.equal(notifications.length, 1);
  assert.deepEqual(await addLike(prisma, identity), { created: true, likeCount: 1 });
  assert.equal(notifications.length, 2);
  assert.notEqual(notifications[0].eventId, notifications[1].eventId);
  assert.equal(notifications[1].readAt, undefined);
});

test("owners liking their own projects do not notify themselves", async () => {
  const { prisma, notifications } = database({ ownerId: identity.userId });
  assert.deepEqual(await addLike(prisma, identity), { created: true, likeCount: 1 });
  assert.equal(notifications.length, 0);
});

test("notification failure rolls back the like so a retry can deliver it", async () => {
  const { prisma, likes, notifications } = database({ failNotification: true });
  await assert.rejects(addLike(prisma, identity), /notification insert failed/);
  assert.equal(likes.size, 0);
  assert.equal(notifications.length, 0);
});
