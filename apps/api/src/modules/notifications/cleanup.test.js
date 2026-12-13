import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCleanup, purgeExpired } from './cleanup.js';

test('정리 시각은 매일 한국 시간 03시다', () => {
  assert.equal(nextCleanup(new Date('2026-12-08T17:00:00Z')).toISOString(), '2026-12-08T18:00:00.000Z');
  assert.equal(nextCleanup(new Date('2026-12-08T18:00:00Z')).toISOString(), '2026-12-09T18:00:00.000Z');
});
test('만료 시각이 지난 알림만 삭제한다', async () => {
  let where;
  const now = new Date('2026-12-08T18:00:00Z');
  const count = await purgeExpired({ notification: { deleteMany: async (args) => { where = args.where; return { count: 2 }; } } }, now);
  assert.equal(count, 2);
  assert.equal(where.expiresAt.lte, now);
});
