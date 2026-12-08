import { Router } from 'express';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createNotificationsRouter({ service, requireAuth, requireCsrf, afterMutation = async () => {}, now = () => new Date() }) {
  if (!service || typeof requireAuth !== 'function' || typeof requireCsrf !== 'function') throw new TypeError('Notification router requires authentication and CSRF dependencies');
  const router = Router();
  router.use(requireAuth);
  router.get('/', async (req, res) => {
    const page = Number(req.query.page ?? 1), limit = Number(req.query.limit ?? 20), filter = req.query.filter ?? 'all';
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isInteger(limit) || limit < 1 || limit > 100 || !['all', 'unread', 'read'].includes(filter)) return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: '목록 조건을 확인해 주세요.' } });
    res.set('Cache-Control', 'private, no-store');
    return res.json(await service.listPage(req.auth.userId, now(), { page, limit, filter }));
  });
  router.get('/unread-count', async (req, res) => { res.set('Cache-Control', 'private, no-store'); res.json({ count: await service.unreadCount(req.auth.userId, now()) }); });
  router.patch('/read-all', requireCsrf, async (req, res) => { const updatedCount = await service.markAllRead(req.auth.userId, now()); await afterMutation(req); res.json({ updatedCount }); });
  router.patch('/:id/read', requireCsrf, async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: '알림 ID를 확인해 주세요.' } });
    res.set('Cache-Control', 'private, no-store');
    const item = await service.markRead(req.auth.userId, req.params.id, now());
    await afterMutation(req);
    return res.json(item);
  });
  router.delete('/:id', requireCsrf, async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: '알림 ID를 확인해 주세요.' } });
    if (!await service.deleteRead(req.auth.userId, req.params.id, now())) return res.status(404).json({ error: { code: 'NOTIFICATION_NOT_FOUND', message: '읽은 알림을 찾을 수 없습니다.' } });
    await afterMutation(req);
    return res.status(204).end();
  });
  router.use((error, _req, res, next) => {
    if (error.code === 'NOTIFICATION_NOT_FOUND') return res.status(404).json({ error: { code: error.code, message: '알림을 찾을 수 없습니다.' } });
    if (error.code === 'NOT_READ') return res.status(400).json({ error: { code: error.code, message: '읽지 않은 알림은 삭제할 수 없습니다.' } });
    return next(error);
  });
  return router;
}
