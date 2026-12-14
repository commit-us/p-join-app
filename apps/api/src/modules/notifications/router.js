import { Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import { touchSessionAfterCommit } from "../../auth/session.js";
import { ApiError } from "../../errors.js";
import { isUuid } from "../../projects/service.js";

function invalidQuery() {
  return new ApiError(400, "INVALID_QUERY", "알림 조회 조건을 확인해 주세요.");
}

export function createNotificationsRouter(prisma, requireCsrf, context) {
  const router = Router();
  for (const path of ["/", "/unread-count", "/read-all", "/:id/read", "/:id"]) router.options(path, context);
  router.use(context, requireAuthentication, (request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    response.locals.notificationScope = { recipientId: request.auth.userId, expiresAt: { gt: new Date() } };
    next();
  });

  router.get("/", async (request, response) => {
    const { page = "1", limit = "20", filter = "all" } = request.query;
    const offset = (Number(page) - 1) * Number(limit);
    if (typeof page !== "string" || !/^\d{1,6}$/.test(page) || Number(page) < 1 ||
        typeof limit !== "string" || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100 ||
        !["all", "unread", "read"].includes(filter)) throw invalidQuery();

    const scope = response.locals.notificationScope;
    const where = { ...scope, ...(filter === "unread" && { readAt: null }),
      ...(filter === "read" && { readAt: { not: null } }) };
    const [items, total, all, unread] = await prisma.$transaction([
      prisma.notification.findMany({ where, skip: offset, take: Number(limit), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: scope }),
      prisma.notification.count({ where: { ...scope, readAt: null } }),
    ], { isolationLevel: "RepeatableRead" });
    response.json({ data: { items, total, page: Number(page), limit: Number(limit), counts: { all, unread, read: all - unread } } });
  });

  router.get("/unread-count", async (_request, response) => {
    const count = await prisma.notification.count({ where: { ...response.locals.notificationScope, readAt: null } });
    response.json({ data: { count } });
  });

  router.patch("/read-all", requireCsrf, async (request, response) => {
    const { count } = await prisma.notification.updateMany({
      where: { ...response.locals.notificationScope, readAt: null }, data: { readAt: new Date() },
    });
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data: { updatedCount: count } });
  });

  router.patch("/:id/read", requireCsrf, async (request, response) => {
    if (!isUuid(request.params.id)) throw invalidQuery();
    const where = { ...response.locals.notificationScope, id: request.params.id };
    const [, item] = await prisma.$transaction([
      prisma.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } }),
      prisma.notification.findFirst({ where }),
    ]);
    if (!item) throw new ApiError(404, "NOT_FOUND", "알림을 찾을 수 없습니다.");
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.json({ data: item });
  });

  router.delete("/:id", requireCsrf, async (request, response) => {
    if (!isUuid(request.params.id)) throw invalidQuery();
    const where = { ...response.locals.notificationScope, id: request.params.id };
    const { count } = await prisma.notification.deleteMany({ where: { ...where, readAt: { not: null } } });
    if (!count) {
      if (await prisma.notification.findFirst({ where, select: { id: true } })) {
        throw new ApiError(400, "NOT_READ", "읽지 않은 알림은 삭제할 수 없습니다.");
      }
      throw new ApiError(404, "NOT_FOUND", "알림을 찾을 수 없습니다.");
    }
    await touchSessionAfterCommit(prisma, request.auth.sessionId);
    response.status(204).end();
  });

  return router;
}
