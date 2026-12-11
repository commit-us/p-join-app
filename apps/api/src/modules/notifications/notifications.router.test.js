import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createNotificationsRouter } from './notifications.router.js';

const id = '22222222-2222-4222-8222-222222222222';
async function withServer(fn) {
  const app = express();
  const requireAuth = (req, res, next) => { if (!req.get('x-user')) return res.sendStatus(401); req.auth = { userId: req.get('x-user') }; next(); };
  const requireCsrf = (req, res, next) => req.get('x-csrf') === 'ok' ? next() : res.sendStatus(403);
  const service = { list: async (user) => [{ notificationId: id, recipientId: user }], markRead: async (user) => ({ notificationId: id, recipientId: user }) };
  app.use('/notifications', createNotificationsRouter({ service, requireAuth, requireCsrf }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try { await fn(`http://127.0.0.1:${server.address().port}/notifications`); } finally { await new Promise((resolve) => server.close(resolve)); }
}
test('알림 조회와 읽음 처리는 인증 및 CSRF를 요구한다', async () => withServer(async (url) => {
  assert.equal((await fetch(url)).status, 401);
  const read = await fetch(`${url}/${id}/read`, { method: 'PATCH', headers: { 'x-user': 'u1' } });
  assert.equal(read.status, 403);
  const ok = await fetch(`${url}/${id}/read`, { method: 'PATCH', headers: { 'x-user': 'u1', 'x-csrf': 'ok' } });
  assert.equal((await ok.json()).recipientId, 'u1');
}));
