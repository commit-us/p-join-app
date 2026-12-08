import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCreate, prepareUpdate } from './schedules.rules.js';

const now = new Date('2026-12-08T00:00:00.000Z');
const existing = { startsAt: new Date('2026-12-09T00:00:00.000Z'), endsAt: new Date('2026-12-09T01:00:00.000Z'), updatedAt: now, title: '기존' };

test('등록 시 현재 또는 과거 시작을 거절한다', () => {
  assert.throws(() => prepareCreate({ startsAt: now }, now), { code: 'SCHEDULE_IN_PAST', status: 422 });
  assert.deepEqual(prepareCreate({ startsAt: existing.startsAt }, now), { startsAt: existing.startsAt });
});

test('오래된 수정은 최신 일정과 함께 충돌을 알린다', () => {
  assert.throws(() => prepareUpdate(existing, { baseUpdatedAt: new Date(now.getTime() - 1), changes: { title: '수정' } }, now),
    (error) => error.code === 'SCHEDULE_CONFLICT' && error.status === 409 && error.details.latest === existing);
});

test('기존 값과 합쳐 시작과 종료 순서를 검증한다', () => {
  assert.throws(() => prepareUpdate(existing, { baseUpdatedAt: now, changes: { startsAt: existing.endsAt } }, now),
    { code: 'VALIDATION_FAILED', status: 400 });
});

test('지난 일정의 내용은 수정 가능하지만 시작을 다른 과거로 바꿀 수 없다', () => {
  const past = { ...existing, startsAt: new Date('2026-12-01T00:00:00Z'), endsAt: null };
  assert.equal(prepareUpdate(past, { baseUpdatedAt: now, changes: { title: '변경' } }, now).title, '변경');
  assert.throws(() => prepareUpdate(past, { baseUpdatedAt: now, changes: { startsAt: new Date('2026-12-02T00:00:00Z') } }, now),
    { code: 'SCHEDULE_IN_PAST', status: 422 });
});

test('갱신 시각은 기준 시각보다 항상 1ms 이상 크다', () => {
  const update = prepareUpdate(existing, { baseUpdatedAt: now, changes: { title: null } }, now);
  assert.equal(update.title, null);
  assert.equal(update.updatedAt.getTime(), now.getTime() + 1);
});
