import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createScheduleService } from './modules/schedules/schedules.service.js';
import { createNotificationService } from './modules/notifications/notifications.service.js';
import { notifyApplicationEvent } from './modules/notifications/application-events.js';
import { createApp } from './app.js';
import { calculateSessionExpiresAt } from './auth/session-policy.js';
import request from 'supertest';

const databaseUrl = process.env.PJOIN_TEST_DATABASE_URL;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '55432' || url.pathname !== '/pjoin_test') throw new Error('DB integration tests require the dedicated local pjoin_test database on port 55432');
}

test('PostgreSQL: 일정 충돌·프로젝트 격리와 알림 중복·읽음·만료', { skip: !databaseUrl }, async () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const ownerId = randomUUID(), applicantId = randomUUID(), projectId = randomUUID(), otherProjectId = randomUUID();
  const now = new Date(), start = new Date(now.getTime() + 86400000);
  try {
    await prisma.user.createMany({ data: [{ id: ownerId, nickname: `owner-${ownerId}` }, { id: applicantId, nickname: `applicant-${applicantId}` }] });
    await prisma.project.createMany({ data: [projectId, otherProjectId].map((id) => ({ id, ownerId, title: '테스트', description: '테스트', lifecycleStatus: 'active' })) });
    const schedules = createScheduleService(prisma);
    const created = await schedules.create(projectId, ownerId, { title: '회의', description: null, startsAt: start, endsAt: null, timezone: 'Asia/Seoul', platform: null, meetingUrl: null }, now);
    assert.equal(created.startsAt, start.toISOString());
    await assert.rejects(schedules.remove(otherProjectId, created.id, new Date(created.updatedAt)), { code: 'SCHEDULE_NOT_FOUND' });
    const baseUpdatedAt = new Date(created.updatedAt);
    const result = await Promise.allSettled(['A', 'B'].map((title) => schedules.update(projectId, created.id, { baseUpdatedAt, changes: { title } }, new Date())));
    assert.equal(result.filter((item) => item.status === 'fulfilled').length, 1);
    assert.equal(result.find((item) => item.status === 'rejected').reason.code, 'SCHEDULE_CONFLICT');

    const sessionId = randomUUID();
    await prisma.session.create({ data: { id: sessionId, userId: ownerId, authVersion: 0, loginAt: now, lastActivityAt: now, expiresAt: calculateSessionExpiresAt(now) } });
    const app = createApp({ prisma, storage: {} });
    const cookie = `pjoin_session=${sessionId}`;
    const list = await request(app).get(`/api/projects/${projectId}/schedules`).set('Cookie', cookie);
    assert.equal(list.status, 200);
    assert.equal(list.body.items.length, 1);
    const token = await request(app).get('/api/auth/csrf-token').set('Cookie', cookie);
    const csrfCookie = token.headers['set-cookie'].find((value) => value.startsWith('pjoin_csrf=')).split(';')[0];
    const current = list.body.items[0];
    const patched = await request(app).patch(`/api/projects/${projectId}/schedules/${created.id}`).set('Cookie', [cookie, csrfCookie]).set('Origin', 'http://localhost:3000').set('X-CSRF-Token', token.body.data.csrfToken).send({ baseUpdatedAt: current.updatedAt, title: '실제 API 변경' });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.title, '실제 API 변경');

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
    await prisma.project.deleteMany({ where: { id: { in: [projectId, otherProjectId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, applicantId] } } });
    await prisma.$disconnect();
  }
});
