import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRoleLoader } from './schedules.access.js';

test('소유자와 멤버 여부는 해당 프로젝트에서 확인한다', async () => {
  const prisma = { project: { findUnique: async ({ where }) => where.id === 'p' ? { ownerId: 'owner' } : null }, projectMember: { findUnique: async ({ where }) => where.projectId_userId.projectId === 'p' && where.projectId_userId.userId === 'member' ? {} : null } };
  const role = createProjectRoleLoader(prisma);
  assert.equal(await role('missing', 'owner'), 'NO_PROJECT');
  assert.equal(await role('p', 'owner'), 'OWNER');
  assert.equal(await role('p', 'member'), 'MEMBER');
  assert.equal(await role('p', 'outsider'), 'NONE');
});
