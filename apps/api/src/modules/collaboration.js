import { json } from 'express';
import { createNotificationService } from './notifications/notifications.service.js';
import { createNotificationsRouter } from './notifications/notifications.router.js';
import { startNotificationCleanup } from './notifications/cleanup.js';
import { touchSessionAfterCommit } from '../auth/session.js';

// Call after constructing the team's session and CSRF middleware, before its API 404 handler.
export function mountCollaboration(app, { prisma, context, requireAuth, requireCsrf }) {
  if (!Array.isArray(context) || context.length === 0 || typeof requireAuth !== 'function' || typeof requireCsrf !== 'function') throw new TypeError('Session context, auth and CSRF are required');
  const afterMutation = (req) => touchSessionAfterCommit(prisma, req.auth.sessionId);
  app.use('/api/notifications', context, json({ limit: '16kb' }), createNotificationsRouter({ service: createNotificationService(prisma), requireAuth, requireCsrf, afterMutation }));
  return startNotificationCleanup(prisma);
}
