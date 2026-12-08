import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from './app.js';
import { calculateSessionExpiresAt } from './auth/session-policy.js';

const sessionId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const projectId = '00000000-0000-4000-8000-000000000003';
const origin = 'http://localhost:3000';

function setup() {
  const now = new Date();
  let touched = 0;
  const session = { id: sessionId, userId, authVersion: 0, loginAt: now, lastActivityAt: now, expiresAt: calculateSessionExpiresAt(now), user: { id: userId, status: 'ACTIVE', authVersion: 0 } };
  const prisma = {
    session: { findUnique: async () => session, updateMany: async () => { touched += 1; return { count: 1 }; } },
    project: { findUnique: async () => ({ ownerId: userId }) },
    schedule: { findMany: async () => [], create: async ({ data }) => ({ ...data, id: '00000000-0000-4000-8000-000000000004', createdAt: now, updatedAt: now }) },
    notification: { count: async () => 0 },
  };
  return { app: createApp({ prisma, storage: {} }), getTouches: () => touched };
}

test('공통 세션으로 일정과 알림 API에 접근하고 CSRF 없는 쓰기를 거부한다', async () => {
  const { app, getTouches } = setup();
  assert.equal((await request(app).get('/api/notifications/unread-count')).status, 401);
  const cookie = `pjoin_session=${sessionId}`;
  const list = await request(app).get(`/api/projects/${projectId}/schedules`).set('Cookie', cookie);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items, []);
  const count = await request(app).get('/api/notifications/unread-count').set('Cookie', cookie);
  assert.equal(count.status, 200);
  assert.equal(count.body.count, 0);
  assert.equal(getTouches(), 0);
  const denied = await request(app).post(`/api/projects/${projectId}/schedules`).set('Cookie', cookie).set('Origin', origin).send({ startsAt: '2099-01-01T00:00:00Z' });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'INVALID_CSRF_TOKEN');
  const token = await request(app).get('/api/auth/csrf-token').set('Cookie', cookie);
  const csrfCookie = token.headers['set-cookie'].find((value) => value.startsWith('pjoin_csrf=')).split(';')[0];
  const created = await request(app).post(`/api/projects/${projectId}/schedules`).set('Cookie', [cookie, csrfCookie]).set('Origin', origin).set('X-CSRF-Token', token.body.data.csrfToken).send({ startsAt: '2099-01-01T00:00:00Z' });
  assert.equal(created.status, 201);
  assert.equal(created.body.createdBy, userId);
  assert.equal(getTouches(), 1);
});
