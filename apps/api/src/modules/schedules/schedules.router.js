import { Router } from 'express';
import { ScheduleError } from './schedules.errors.js';
import { parseCreate, parseUpdate, parseListQuery, parseBaseUpdatedAt } from './schedules.validation.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createSchedulesRouter({ service, requireAuth, requireCsrf, loadRole, afterMutation = async () => {}, now = () => new Date() }) {
  if (![requireAuth, requireCsrf, loadRole].every((item) => typeof item === 'function') || !service) throw new TypeError('Schedule router requires authentication, CSRF and access dependencies');
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.use(async (req, _res, next) => {
    if (!uuid.test(req.params.projectId)) throw new ScheduleError('VALIDATION_FAILED', 400, { fields: [{ field: 'projectId', reason: 'invalid_uuid' }] });
    const role = await loadRole(req.params.projectId, req.auth.userId);
    if (role === 'NO_PROJECT') throw new ScheduleError('PROJECT_NOT_FOUND', 404);
    if (role !== 'OWNER' && role !== 'MEMBER') throw new ScheduleError('FORBIDDEN_NOT_MEMBER', 403);
    req.scheduleRole = role;
    next();
  });
  const owner = (req, _res, next) => req.scheduleRole === 'OWNER' ? next() : next(new ScheduleError('FORBIDDEN_OWNER_ONLY', 403));
  const checkId = (req, _res, next) => uuid.test(req.params.scheduleId) ? next() : next(new ScheduleError('VALIDATION_FAILED', 400, { fields: [{ field: 'scheduleId', reason: 'invalid_uuid' }] }));
  router.get('/', async (req, res) => res.json({ items: await service.list(req.params.projectId, parseListQuery(req.query, now())) }));
  router.post('/', requireCsrf, owner, async (req, res) => {
    const item = await service.create(req.params.projectId, req.auth.userId, parseCreate(req.body), now());
    await afterMutation(req);
    res.location(`${req.baseUrl}/${item.id}`).status(201).json(item);
  });
  router.patch('/:scheduleId', requireCsrf, owner, checkId, async (req, res) => { const item = await service.update(req.params.projectId, req.params.scheduleId, parseUpdate(req.body), now()); await afterMutation(req); res.json(item); });
  router.delete('/:scheduleId', requireCsrf, owner, checkId, async (req, res) => {
    await service.remove(req.params.projectId, req.params.scheduleId, parseBaseUpdatedAt(req.query.baseUpdatedAt));
    await afterMutation(req);
    res.sendStatus(204);
  });
  router.use((error, _req, res, next) => {
    if (!(error instanceof ScheduleError)) return next(error);
    return res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
  });
  return router;
}
