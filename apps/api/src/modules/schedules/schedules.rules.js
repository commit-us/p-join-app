import { ScheduleError } from './schedules.errors.js';

// These rules accept already validated fields. The caller must enforce project
// access and use an atomic updatedAt condition when persisting an update.
export function prepareCreate(fields, now) {
  if (fields.startsAt <= now) throw new ScheduleError('SCHEDULE_IN_PAST', 422);
  return fields;
}

export function prepareUpdate(existing, { baseUpdatedAt, changes }, now) {
  if (existing.updatedAt.getTime() !== baseUpdatedAt.getTime()) {
    throw new ScheduleError('SCHEDULE_CONFLICT', 409, { latest: existing });
  }
  const startsAt = changes.startsAt ?? existing.startsAt;
  const endsAt = Object.hasOwn(changes, 'endsAt') ? changes.endsAt : existing.endsAt;
  if (endsAt && endsAt <= startsAt) {
    throw new ScheduleError('VALIDATION_FAILED', 400, { fields: [{ field: 'endsAt', reason: 'not_after_start' }] });
  }
  if (startsAt.getTime() !== existing.startsAt.getTime() && startsAt <= now) {
    throw new ScheduleError('SCHEDULE_IN_PAST', 422);
  }
  return { ...changes, updatedAt: new Date(Math.max(now.getTime(), baseUpdatedAt.getTime() + 1)) };
}
