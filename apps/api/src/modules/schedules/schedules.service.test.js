import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduleService } from './schedules.service.js';

const now = new Date('2026-12-08T00:00:00.000Z');
const start = new Date('2026-12-09T00:00:00.000Z');
const fields = { startsAt: start, endsAt: null, title: null, description: null, timezone: 'Asia/Seoul', platform: null, meetingUrl: null };

// In-memory Prisma double: real database guarantees need integration tests.
function database() {
  const rows = [];
  let sequence = 0;
  const matches = (r, w) => r.id === w.id && r.projectId === w.projectId && (!w.updatedAt || r.updatedAt.getTime() === w.updatedAt.getTime());
  return { schedule: {
    async create({ data }) { const row = { ...data, id: String(++sequence), createdAt: now, updatedAt: now, internalField: 'private' }; rows.push(row); return { ...row }; },
    async findFirst({ where, orderBy }) {
      if (where.id) return rows.find((r) => matches(r, where)) || null;
      return (await this.findMany({ where, orderBy }))[0] || null;
    },
    async findMany({ where }) { return rows.filter((r) => r.projectId === where.projectId && r.startsAt >= where.startsAt.gte && (!where.startsAt.lt || r.startsAt < where.startsAt.lt)).sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)); },
    async updateMany({ where, data }) { const row = rows.find((r) => matches(r, where)); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; },
    async deleteMany({ where }) { const index = rows.findIndex((r) => matches(r, where)); if (index < 0) return { count: 0 }; rows.splice(index, 1); return { count: 1 }; },
  } };
}

test('프로젝트별 일정 생성·조회 및 다음 일정', async () => {
  const service = createScheduleService(database());
  const first = await service.create('p1', 'u1', fields, now);
  await service.create('p2', 'u2', fields, now);
  assert.equal(first.createdBy, 'u1');
  assert.equal(Object.hasOwn(first, 'internalField'), false);
  assert.equal(first.startsAt, start.toISOString());
  assert.equal((await service.list('p1', { from: now, to: new Date('2026-12-10T00:00:00Z') })).length, 1);
  assert.equal((await service.findNext('p1', now)).id, first.id);
  assert.equal(await service.findNext('empty', now), null);
});

test('같은 기준값으로 동시에 수정하면 한 번만 성공한다', async () => {
  const service = createScheduleService(database());
  const created = await service.create('p1', 'u1', fields, now);
  const change = (title) => service.update('p1', created.id, { baseUpdatedAt: now, changes: { title } }, now);
  const results = await Promise.allSettled([change('A'), change('B')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'SCHEDULE_CONFLICT');
});

test('다른 프로젝트의 일정은 수정·삭제할 수 없고 오래된 삭제는 충돌한다', async () => {
  const service = createScheduleService(database());
  const created = await service.create('p1', 'u1', fields, now);
  await assert.rejects(service.remove('p2', created.id, now), { code: 'SCHEDULE_NOT_FOUND' });
  const updated = await service.update('p1', created.id, { baseUpdatedAt: now, changes: { title: '수정' } }, now);
  await assert.rejects(service.remove('p1', created.id, now), { code: 'SCHEDULE_CONFLICT' });
  await service.remove('p1', created.id, new Date(updated.updatedAt));
  await assert.rejects(service.remove('p1', created.id, now), { code: 'SCHEDULE_NOT_FOUND' });
});
