import { ScheduleError } from './schedules.errors.js';
import { prepareCreate, prepareUpdate } from './schedules.rules.js';

const orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
const fields = ['id', 'projectId', 'createdBy', 'title', 'description', 'startsAt', 'endsAt', 'timezone', 'platform', 'meetingUrl', 'createdAt', 'updatedAt'];
const dto = (row) => row && Object.fromEntries(fields.map((key) => [key, row[key] instanceof Date ? row[key].toISOString() : row[key]]));

// This service requires project authorization to be performed by its caller.
export function createScheduleService(prisma) {
  async function current(projectId, id) {
    const row = await prisma.schedule.findFirst({ where: { projectId, id } });
    if (!row) throw new ScheduleError('SCHEDULE_NOT_FOUND', 404);
    return row;
  }
  async function missingOrConflict(projectId, id) {
    const latest = await current(projectId, id);
    throw new ScheduleError('SCHEDULE_CONFLICT', 409, { latest: dto(latest) });
  }
  return {
    async list(projectId, { from, to }) {
      return (await prisma.schedule.findMany({ where: { projectId, startsAt: { gte: from, lt: to } }, orderBy })).map(dto);
    },
    async findNext(projectId, now) {
      return dto(await prisma.schedule.findFirst({ where: { projectId, startsAt: { gte: now } }, orderBy }));
    },
    async create(projectId, userId, fields, now) {
      prepareCreate(fields, now);
      return dto(await prisma.schedule.create({ data: { ...fields, projectId, createdBy: userId } }));
    },
    async update(projectId, id, input, now) {
      const existing = await current(projectId, id);
      let data;
      try { data = prepareUpdate(existing, input, now); }
      catch (error) {
        if (error.code === 'SCHEDULE_CONFLICT') error.details.latest = dto(existing);
        throw error;
      }
      const result = await prisma.schedule.updateMany({ where: { projectId, id, updatedAt: input.baseUpdatedAt }, data });
      if (!result.count) await missingOrConflict(projectId, id);
      return dto(await current(projectId, id));
    },
    async remove(projectId, id, baseUpdatedAt) {
      const result = await prisma.schedule.deleteMany({ where: { projectId, id, updatedAt: baseUpdatedAt } });
      if (!result.count) await missingOrConflict(projectId, id);
    },
  };
}
