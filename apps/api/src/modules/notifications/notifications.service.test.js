import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotificationService } from './notifications.service.js';

const now = new Date('2026-12-08T00:00:00.000Z');
function database() {
  const rows = [
    { notificationId: 'a', recipientId: 'u1', readAt: null, expiresAt: new Date(now.getTime() + 10000), createdAt: now },
    { notificationId: 'b', recipientId: 'u2', readAt: null, expiresAt: new Date(now.getTime() + 10000), createdAt: now },
    { notificationId: 'c', recipientId: 'u1', readAt: null, expiresAt: now, createdAt: now },
  ];
  const visible = (r, w) => r.recipientId === w.recipientId && (!w.notificationId || r.notificationId === w.notificationId) && (!w.expiresAt || r.expiresAt > w.expiresAt.gt);
  return { notification: {
    async findMany({ where }) { return rows.filter((r) => visible(r, where)).map((r) => ({ ...r })); },
    async findFirst({ where }) { const row = rows.find((r) => visible(r, where)); return row ? { ...row } : null; },
    async updateMany({ where, data }) { const row = rows.find((r) => visible(r, where) && r.readAt === null); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; },
    async createMany({ data }) { if (rows.some((r) => r.recipientId === data.recipientId && r.dedupeKey === data.dedupeKey)) return { count: 0 }; rows.push({ ...data }); return { count: 1 }; },
  } };
}

test('목록에는 본인의 만료되지 않은 알림만 반환한다', async () => {
  const service = createNotificationService(database());
  assert.deepEqual((await service.list('u1', now)).map((r) => r.notificationId), ['a']);
});
test('같은 이벤트의 중복 알림은 한 번만 생성한다', async () => {
  const service = createNotificationService(database());
  const event = { recipientId: 'u1', actorId: null, type: 'APPLICATION_APPROVED', targetType: 'APPLICATION', targetId: 'a1', dedupeKey: 'event-1', message: '지원이 승인되었습니다.', targetUrl: '/dashboard' };
  assert.equal(await service.create(event), true);
  assert.equal(await service.create(event), false);
  await assert.rejects(service.create({ ...event, dedupeKey: '' }), { code: 'VALIDATION_FAILED' });
  await assert.rejects(service.create({ ...event, targetUrl: 'https://evil.example' }), { code: 'VALIDATION_FAILED' });
  assert.equal(await service.create({ ...event, actorId: 'u1', dedupeKey: 'self' }), false);
});

test('타인의 알림과 만료된 알림을 읽음 처리할 수 없다', async () => {
  const service = createNotificationService(database());
  await assert.rejects(service.markRead('u1', 'b', now), { code: 'NOTIFICATION_NOT_FOUND' });
  await assert.rejects(service.markRead('u1', 'c', now), { code: 'NOTIFICATION_NOT_FOUND' });
});

test('읽음 처리는 반복해도 최초 읽음 시각을 유지한다', async () => {
  const service = createNotificationService(database());
  assert.equal((await service.markRead('u1', 'a', now)).readAt, now.toISOString());
  assert.equal((await service.markRead('u1', 'a', new Date(now.getTime() + 1000))).readAt, now.toISOString());
});
test('전체 읽음과 읽은 알림 삭제는 수신자 범위 안에서만 처리한다', async () => {
  const calls = [];
  const prisma = { notification: {
    count: async (args) => { calls.push(args); return 2; },
    updateMany: async (args) => { calls.push(args); return { count: 2 }; },
    deleteMany: async (args) => { calls.push(args); return { count: 1 }; },
  } };
  const service = createNotificationService(prisma);
  assert.equal(await service.unreadCount('u1', now), 2);
  assert.equal(await service.markAllRead('u1', now), 2);
  assert.equal(await service.deleteRead('u1', 'a', now), true);
  assert.ok(calls.every((call) => call.where.recipientId === 'u1'));
  assert.equal(calls[0].where.readAt, null);
  assert.equal(calls[1].where.readAt, null);
  assert.deepEqual(calls[2].where.readAt, { not: null });
});
test('목록은 필터 및 페이지를 적용하고 총 개수를 반환한다', async () => {
  let params;
  const prisma = { notification: { findMany: async (args) => { params = args; return []; }, count: async () => 23 } };
  const result = await createNotificationService(prisma).listPage('u1', now, { page: 2, limit: 10, filter: 'unread' });
  assert.equal(result.total, 23);
  assert.equal(params.skip, 10);
  assert.equal(params.take, 10);
  assert.equal(params.where.recipientId, 'u1');
  assert.equal(params.where.readAt, null);
});
test('읽은 알림을 필터링하고 전체·읽지 않음 건수를 반환한다', async () => {
  let query;
  const prisma = { notification: {
    findMany: async (args) => { query = args; return []; },
    count: async ({ where }) => where.readAt === null ? 2 : where.readAt ? 3 : 5,
  } };
  const result = await createNotificationService(prisma).listPage('u1', now, { page: 1, limit: 20, filter: 'read' });
  assert.deepEqual(query.where.readAt, { not: null });
  assert.deepEqual(result.counts, { all: 5, unread: 2, read: 3 });
  assert.equal(result.total, 3);
});
test('읽지 않은 알림 삭제는 거절한다', async () => {
  const service = createNotificationService({ notification: { deleteMany: async () => ({ count: 0 }), findFirst: async () => ({ readAt: null }) } });
  await assert.rejects(service.deleteRead('u1', 'a', now), { code: 'NOT_READ', status: 400 });
});
