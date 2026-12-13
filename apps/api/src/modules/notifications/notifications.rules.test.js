import test from 'node:test';
import assert from 'node:assert/strict';
import { isVisible, markRead } from './notifications.rules.js';

const now = new Date('2026-12-08T00:00:00.000Z');

test('만료되지 않은 알림만 표시한다', () => {
  assert.equal(isVisible({ expiresAt: null }, now), true);
  assert.equal(isVisible({ expiresAt: new Date(now.getTime() + 1) }, now), true);
  assert.equal(isVisible({ expiresAt: now }, now), false);
});

test('읽음 처리를 반복해도 최초 읽음 시각은 유지한다', () => {
  const first = markRead({ readAt: null }, now);
  assert.equal(first.readAt, now);
  assert.equal(markRead(first, new Date(now.getTime() + 1000)).readAt, now);
});
