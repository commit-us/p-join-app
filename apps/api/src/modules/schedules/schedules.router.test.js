import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createSchedulesRouter } from './schedules.router.js';

const projectId = '11111111-1111-4111-8111-111111111111';
const scheduleId = '22222222-2222-4222-8222-222222222222';
const base = '2026-12-08T00:00:00.000Z';
async function withServer(fn) {
  const app = express();
  app.use(express.json());
  const requireAuth = (req, res, next) => { if (!req.get('x-user')) return res.sendStatus(401); req.auth = { userId: req.get('x-user') }; next(); };
  const requireCsrf = (req, res, next) => req.get('x-csrf') === 'ok' ? next() : res.sendStatus(403);
  const service = { list: async () => [{ id: scheduleId }], create: async (p, u, fields) => ({ id: scheduleId, projectId: p, createdBy: u, ...fields }), update: async () => ({ id: scheduleId }), remove: async () => {} };
  const loadRole = async (_p, user) => ({ owner: 'OWNER', member: 'MEMBER', outsider: 'NONE' })[user];
  app.use('/projects/:projectId/schedules', createSchedulesRouter({ service, requireAuth, requireCsrf, loadRole, now: () => new Date(base) }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try { await fn(`http://127.0.0.1:${server.address().port}/projects/${projectId}/schedules`); } finally { await new Promise((resolve) => server.close(resolve)); }
}
const request = (url, user, options = {}) => fetch(url, { ...options, headers: { ...(user ? { 'x-user': user } : {}), ...(options.headers || {}) } });

test('인증 및 프로젝트 멤버 권한을 확인한다', async () => withServer(async (url) => {
  assert.equal((await request(url)).status, 401);
  assert.equal((await request(url, 'outsider')).status, 403);
  assert.equal((await request(url, 'member')).status, 200);
}));
test('수정은 소유자와 CSRF 검사가 필요하다', async () => withServer(async (url) => {
  const options = { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': 'ok' }, body: JSON.stringify({ startsAt: '2026-12-09T00:00:00Z' }) };
  assert.equal((await request(url, 'member', options)).status, 403);
  assert.equal((await request(url, 'owner', { ...options, headers: { 'content-type': 'application/json' } })).status, 403);
  const response = await request(url, 'owner', options);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).createdBy, 'owner');
}));
test('잘못된 입력은 400으로 반환한다', async () => withServer(async (url) => {
  const response = await request(url, 'owner', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': 'ok' }, body: '{}' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'VALIDATION_FAILED');
}));
