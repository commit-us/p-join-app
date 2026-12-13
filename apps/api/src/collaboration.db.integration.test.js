import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createNotificationService } from './modules/notifications/notifications.service.js';
import { notifyApplicationEvent } from './modules/notifications/application-events.js';

const databaseUrl = process.env.PJOIN_TEST_DATABASE_URL;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '55432' || url.pathname !== '/pjoin_notifications_test') throw new Error('DB integration tests require the dedicated local pjoin_notifications_test database on port 55432');
}

test('PostgreSQL: 알림 트랜잭션·중복·수신자 격리·읽음·만료', { skip: !databaseUrl }, async () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const ownerId = randomUUID(), applicantId = randomUUID(), projectId = randomUUID();
  const now = new Date();
  try {
    await prisma.user.createMany({ data: [{ id: ownerId, nickname: `owner-${ownerId}` }, { id: applicantId, nickname: `applicant-${applicantId}` }] });
    const event = { eventId: randomUUID(), type: 'APPLICATION_RECEIVED', actorId: applicantId, ownerId, applicantId, projectId, applicationId: randomUUID(), projectTitle: '테스트', actorNickname: '지원자' };
    await assert.rejects(prisma.$transaction(async (tx) => { await notifyApplicationEvent(tx, { ...event, eventId: 'rollback-test' }, now); throw new Error('rollback'); }), /rollback/);
    assert.equal(await prisma.notification.count({ where: { recipientId: ownerId } }), 0);
    assert.equal(await prisma.$transaction((tx) => notifyApplicationEvent(tx, event, now)), true);
    assert.equal(await prisma.$transaction((tx) => notifyApplicationEvent(tx, event, now)), false);
    const notifications = createNotificationService(prisma);
    assert.equal(await notifications.unreadCount(ownerId, now), 1);
    assert.equal(await notifications.unreadCount(applicantId, now), 0);
    const [item] = await notifications.list(ownerId, now);
    assert.equal(item.title, '테스트 · 새 지원');
    await assert.rejects(notifications.deleteRead(ownerId, item.notificationId, now), { code: 'NOT_READ' });
    const first = await notifications.markRead(ownerId, item.notificationId, now);
    const second = await notifications.markRead(ownerId, item.notificationId, new Date(now.getTime() + 1000));
    assert.equal(first.readAt, second.readAt);
    const readPage = await notifications.listPage(ownerId, now, { page: 1, limit: 20, filter: 'read' });
    assert.deepEqual(readPage.counts, { all: 1, unread: 0, read: 1 });
    assert.equal(readPage.items[0].notificationId, item.notificationId);
    assert.equal(await notifications.unreadCount(ownerId, new Date(now.getTime() + 30 * 86400000)), 0);
    assert.equal(await notifications.deleteRead(ownerId, item.notificationId, now), true);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, applicantId] } } });
    await prisma.$disconnect();
  }
});
