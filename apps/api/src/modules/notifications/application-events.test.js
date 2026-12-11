import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyApplicationEvent } from './application-events.js';

test('지원 접수는 소유자에게 중복 방지 키와 내부 링크를 전달한다', async () => {
  let saved;
  const tx = { notification: { createMany: async ({ data }) => { saved = data; return { count: 1 }; } } };
  const event = { eventId: 'transition-1', type: 'APPLICATION_RECEIVED', actorId: 'applicant', ownerId: 'owner', applicantId: 'applicant', projectId: '11111111-1111-4111-8111-111111111111', applicationId: '22222222-2222-4222-8222-222222222222', projectTitle: '팀 프로젝트', actorNickname: '홍길동' };
  assert.equal(await notifyApplicationEvent(tx, event, new Date('2026-12-08T00:00:00Z')), true);
  assert.equal(saved.recipientId, 'owner');
  assert.equal(saved.dedupeKey, 'transition-1');
  assert.equal(saved.targetUrl, `/admin/applicants/${event.projectId}`);
  assert.equal(saved.message, '홍길동님이 팀 프로젝트에 지원했습니다.');
  assert.equal(saved.title, '팀 프로젝트 · 새 지원');
  assert.equal(saved.expiresAt.toISOString(), '2027-01-07T00:00:00.000Z');
});
