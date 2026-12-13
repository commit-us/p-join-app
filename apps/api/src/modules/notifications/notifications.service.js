const publicFields = ['notificationId', 'recipientId', 'actorId', 'type', 'targetType', 'targetId', 'title', 'message', 'targetUrl', 'readAt', 'createdAt', 'expiresAt'];
const dto = (row) => row && Object.fromEntries(publicFields.map((key) => [key, row[key] instanceof Date ? row[key].toISOString() : row[key]]));
const visible = (recipientId, now) => ({ recipientId, expiresAt: { gt: now } });

// The caller must supply the recipient ID from the authenticated session.
// Field names follow the supplied ERD and must be reconciled with the team schema.
export function createNotificationService(prisma) {
  return {
    async create({ recipientId, actorId = null, type, targetType, targetId, dedupeKey, title = null, message, targetUrl }, now = new Date()) {
      const safePath = typeof targetUrl === 'string' && (/^\/(dashboard|notifications)$/.test(targetUrl) || /^\/(project|admin\/applicants)\/[0-9a-f-]{36}$/i.test(targetUrl));
      if (typeof dedupeKey !== 'string' || !dedupeKey.trim() || typeof message !== 'string' || !message.trim() || !safePath) {
        const error = new Error('VALIDATION_FAILED');
        error.code = 'VALIDATION_FAILED';
        throw error;
      }
      if (recipientId === actorId) return false;
      const expiresAt = new Date(now.getTime() + 30 * 86400000);
      const result = await prisma.notification.createMany({ data: { recipientId, actorId, type, targetType, targetId, dedupeKey, title, message, targetUrl, expiresAt }, skipDuplicates: true });
      return result.count === 1;
    },
    async list(recipientId, now) {
      const rows = await prisma.notification.findMany({ where: visible(recipientId, now), orderBy: [{ createdAt: 'desc' }, { notificationId: 'desc' }], take: 100 });
      return rows.map(dto);
    },
    async listPage(recipientId, now, { page, limit, filter }) {
      const base = visible(recipientId, now);
      const where = { ...base, ...(filter === 'unread' ? { readAt: null } : filter === 'read' ? { readAt: { not: null } } : {}) };
      const [rows, total, all, unread] = await Promise.all([
        prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { notificationId: 'desc' }], skip: (page - 1) * limit, take: limit }),
        prisma.notification.count({ where }),
        prisma.notification.count({ where: base }),
        prisma.notification.count({ where: { ...base, readAt: null } }),
      ]);
      return { items: rows.map(dto), page, limit, total, counts: { all, unread, read: all - unread } };
    },
    async unreadCount(recipientId, now) {
      return prisma.notification.count({ where: { ...visible(recipientId, now), readAt: null } });
    },
    async markAllRead(recipientId, now) {
      const result = await prisma.notification.updateMany({ where: { ...visible(recipientId, now), readAt: null }, data: { readAt: now } });
      return result.count;
    },
    async deleteRead(recipientId, notificationId, now) {
      const where = { ...visible(recipientId, now), notificationId };
      const result = await prisma.notification.deleteMany({ where: { ...where, readAt: { not: null } } });
      if (result.count === 1) return true;
      const row = await prisma.notification.findFirst({ where });
      if (row?.readAt === null) { const error = new Error('NOT_READ'); error.code = 'NOT_READ'; error.status = 400; throw error; }
      return false;
    },
    async markRead(recipientId, notificationId, now) {
      const where = { ...visible(recipientId, now), notificationId };
      await prisma.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: now } });
      const row = await prisma.notification.findFirst({ where });
      if (!row) {
        const error = new Error('NOTIFICATION_NOT_FOUND');
        error.code = 'NOTIFICATION_NOT_FOUND';
        error.status = 404;
        throw error;
      }
      return dto(row);
    },
  };
}
