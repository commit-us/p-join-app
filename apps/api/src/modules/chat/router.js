import { json, Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";

// Uses only the applicationId-based support-chat contract. The application owns
// the Prisma repository and optional common transactional Outbox adapter.
export function createChatRouter({ service, context, requireCsrf, afterMutation }) {
  if (!service || !Array.isArray(context) || typeof requireCsrf !== "function" ||
      typeof afterMutation !== "function") throw new TypeError("Chat dependencies required");
  const router = Router();
  for (const path of ["/me/chats", "/me/chats/unread-count", "/applications/:applicationId/messages",
    "/applications/:applicationId/messages/read"]) router.options(path, context);
  router.use(["/me/chats", "/applications/:applicationId/messages"], context, requireAuthentication, (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  });
  router.get("/me/chats", async (req, res) => res.json({ data: await service.listChats(req.auth.userId, req.query) }));
  router.get("/me/chats/unread-count", async (req, res) => res.json({ data: await service.unreadCount(req.auth.userId) }));
  router.get("/applications/:applicationId/messages", async (req, res) => {
    res.json({ data: await service.listMessages(req.auth.userId, req.params.applicationId, req.query) });
  });
  router.post("/applications/:applicationId/messages", requireCsrf, json({ limit: "1mb" }), async (req, res) => {
    const result = await service.sendMessage(req.auth.userId, req.params.applicationId, req.body);
    await afterMutation(req.auth.sessionId);
    res.status(result.created ? 201 : 200).json({ data: result.message });
  });
  router.patch("/applications/:applicationId/messages/read", requireCsrf, json({ limit: "16kb" }), async (req, res) => {
    const result = await service.markRead(req.auth.userId, req.params.applicationId, req.body);
    await afterMutation(req.auth.sessionId);
    res.json({ data: result });
  });
  return router;
}
