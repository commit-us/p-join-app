import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from './app.js';
import { calculateSessionExpiresAt } from './auth/session-policy.js';

const sessionId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const projectId = '00000000-0000-4000-8000-000000000003';
const notificationId = '00000000-0000-4000-8000-000000000004';
const origin = 'http://localhost:3000';

function setup() {
  const now = new Date();
  let touched = 0;
  const session = { id: sessionId, userId, authVersion: 0, loginAt: now, lastActivityAt: now, expiresAt: calculateSessionExpiresAt(now), user: { id: userId, status: 'ACTIVE', authVersion: 0 } };
  const prisma = {
    session: { findUnique: async () => session, updateMany: async () => { touched += 1; return { count: 1 }; } },
    notification: {
      count: async () => 0,
      updateMany: async () => ({ count: 1 }),
      findFirst: async () => ({ notificationId, recipientId: userId, readAt: now }),
    },
  };
  return { app: createApp({ prisma, storage: {} }), getTouches: () => touched };
}

test('일정 API는 등록하지 않는다', async () => {
  const { app } = setup();
  const response = await request(app).get(`/api/projects/${projectId}/schedules`).set('Cookie', `pjoin_session=${sessionId}`);
  assert.equal(response.status, 404);
});

test('알림 API는 공통 세션과 CSRF를 적용하고 읽음 처리 후 세션을 갱신한다', async () => {
  const { app, getTouches } = setup();
  assert.equal((await request(app).get('/api/notifications/unread-count')).status, 401);
  const cookie = `pjoin_session=${sessionId}`;
  const count = await request(app).get('/api/notifications/unread-count').set('Cookie', cookie);
  assert.equal(count.status, 200);
  assert.equal(count.body.count, 0);
  assert.equal(getTouches(), 0);
  const path = `/api/notifications/${notificationId}/read`;
  const denied = await request(app).patch(path).set('Cookie', cookie).set('Origin', origin);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'INVALID_CSRF_TOKEN');
  const token = await request(app).get('/api/auth/csrf-token').set('Cookie', cookie);
  const csrfCookie = token.headers['set-cookie'].find((value) => value.startsWith('pjoin_csrf=')).split(';')[0];
  const updated = await request(app).patch(path).set('Cookie', [cookie, csrfCookie]).set('Origin', origin).set('X-CSRF-Token', token.body.data.csrfToken);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.recipientId, userId);
  assert.equal(getTouches(), 1);
});
