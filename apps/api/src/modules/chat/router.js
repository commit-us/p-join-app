import { json, Router } from "express";
import { requireAuthentication } from "../../auth/middleware.js";
import { createAttachmentStorage } from "./attachment-storage.js";

// Uses the application chat and pre-application project inquiry contracts. The
// application owns the Prisma repository and optional common transactional Outbox adapter.
export function createChatRouter({ service, context, requireCsrf, afterMutation, eventBus, publishMessagesLocally = true, attachmentStorage = createAttachmentStorage() }) {
  if (!service || !Array.isArray(context) || typeof requireCsrf !== "function" ||
      typeof afterMutation !== "function") throw new TypeError("Chat dependencies required");
  const router = Router();
  for (const [base, scopeKey] of [["/applications/:applicationId/chat", "applicationId"],
    ["/inquiry-chats/:inquiryChatId/chat", "inquiryChatId"]]) {
    router.options([base, `${base}/leave`, `${base}/pin`], context);
    router.use(base, context, requireAuthentication, (_req, res, next) => {
      res.set("Cache-Control", "private, no-store"); next();
    });
    if (scopeKey === "applicationId") router.get(base, async (req, res) => {
      res.json({ data: await service.resolveApplicationChat(req.auth.userId, req.params.applicationId) });
    });
    router.post(`${base}/leave`, requireCsrf, async (req, res) => {
      const data = await service.leaveChat(req.auth.userId, { [scopeKey]: req.params[scopeKey] });
      if (publishMessagesLocally) for (const recipient of data.recipientIds ?? []) eventBus?.publish(recipient);
      await afterMutation(req.auth.sessionId);
      res.json({ data });
    });
    router.patch(`${base}/pin`, requireCsrf, json({ limit: "16kb" }), async (req, res) => {
      const data = await service.pinChat(req.auth.userId, { [scopeKey]: req.params[scopeKey] }, req.body);
      await afterMutation(req.auth.sessionId);
      res.json({ data });
    });
  }
  for (const [base, scopeKey] of [["/applications/:applicationId/attachments", "applicationId"],
    ["/inquiry-chats/:inquiryChatId/attachments", "inquiryChatId"]]) {
    router.options([base, `${base}/:attachmentId`], context);
    router.use(base, context, requireAuthentication, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
    router.get(base, async (req, res) => {
      res.json({ data: await service.pendingAttachments(req.auth.userId, { [scopeKey]: req.params[scopeKey] }) });
    });
    router.post(base, requireCsrf, async (req, res) => {
      const target = { [scopeKey]: req.params[scopeKey] };
      await service.authorizeAttachment(req.auth.userId, target);
      let persisted = false;
      try {
        await attachmentStorage.receive(req, res);
        const metadata = await attachmentStorage.inspect(req.file);
        const attachment = await service.saveAttachment(req.auth.userId, target, metadata);
        persisted = true;
        await afterMutation(req.auth.sessionId);
        res.status(201).json({ data: attachment });
      } catch (error) {
        if (!persisted && req.file?.filename) await attachmentStorage.remove(req.file.filename).catch(() => {
          console.error("Chat temporary file cleanup failed");
        });
        throw error;
      }
    });
    router.get(`${base}/:attachmentId`, async (req, res, next) => {
      const file = await service.getAttachment(req.auth.userId, { [scopeKey]: req.params[scopeKey] }, req.params.attachmentId);
      res.download(attachmentStorage.pathFor(file.storageKey), file.originalName, { headers: {
        "Content-Type": file.mediaType, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'",
        "Cache-Control": "private, no-store",
      } }, (error) => { if (error) next(error); });
    });
    router.delete(`${base}/:attachmentId`, requireCsrf, async (req, res) => {
      const key = await service.removeAttachment(req.auth.userId, { [scopeKey]: req.params[scopeKey] }, req.params.attachmentId);
      await attachmentStorage.remove(key);
      await afterMutation(req.auth.sessionId);
      res.sendStatus(204);
    });
  }
  for (const path of ["/me/chats", "/me/chats/unread-count", "/applications/:applicationId/messages",
    "/applications/:applicationId/messages/read", "/projects/:projectId/inquiry-chats",
    "/inquiry-chats/:inquiryChatId/messages", "/inquiry-chats/:inquiryChatId/messages/read"]) router.options(path, context);
  router.use(["/me/chats", "/applications/:applicationId/messages", "/projects/:projectId/inquiry-chats",
    "/inquiry-chats/:inquiryChatId/messages"], context, requireAuthentication, (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  });
  router.get("/me/chats", async (req, res) => res.json({ data: await service.listChats(req.auth.userId, req.query) }));
  router.get("/me/chats/events", (req, res) => {
    res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "private, no-cache, no-transform",
      Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    eventBus?.subscribe(req.auth.userId, res);
  });
  router.get("/me/chats/unread-count", async (req, res) => res.json({ data: await service.unreadCount(req.auth.userId, req.query) }));
  router.post("/projects/:projectId/inquiry-chats", requireCsrf, json({ limit: "16kb" }), async (req, res) => {
    const result = await service.openProjectInquiryChat(req.auth.userId, req.params.projectId, req.body?.participantId);
    await afterMutation(req.auth.sessionId);
    res.status(200).json({ data: result });
  });
  router.get("/applications/:applicationId/messages", async (req, res) => {
    res.json({ data: await service.listMessages(req.auth.userId, req.params.applicationId, req.query) });
  });
  router.post("/applications/:applicationId/messages", requireCsrf, json({ limit: "1mb" }), async (req, res) => {
    const result = await service.sendMessage(req.auth.userId, req.params.applicationId, req.body);
    if (result.created && publishMessagesLocally) eventBus?.publish(result.recipientId);
    if (result.created && publishMessagesLocally) eventBus?.publish(req.auth.userId);
    await afterMutation(req.auth.sessionId);
    res.status(result.created ? 201 : 200).json({ data: result.message });
  });
  router.patch("/applications/:applicationId/messages/read", requireCsrf, json({ limit: "16kb" }), async (req, res) => {
    const result = await service.markRead(req.auth.userId, req.params.applicationId, req.body);
    eventBus?.publish(result.recipientId);
    await afterMutation(req.auth.sessionId);
    res.json({ data: result });
  });
  router.get("/inquiry-chats/:inquiryChatId/messages", async (req, res) => {
    res.json({ data: await service.listInquiryMessages(req.auth.userId, req.params.inquiryChatId, req.query) });
  });
  router.post("/inquiry-chats/:inquiryChatId/messages", requireCsrf, json({ limit: "1mb" }), async (req, res) => {
    const result = await service.sendInquiryMessage(req.auth.userId, req.params.inquiryChatId, req.body);
    if (result.created && publishMessagesLocally) eventBus?.publish(result.recipientId);
    if (result.created && publishMessagesLocally) eventBus?.publish(req.auth.userId);
    await afterMutation(req.auth.sessionId);
    res.status(result.created ? 201 : 200).json({ data: result.message });
  });
  router.patch("/inquiry-chats/:inquiryChatId/messages/read", requireCsrf, json({ limit: "16kb" }), async (req, res) => {
    const result = await service.markInquiryRead(req.auth.userId, req.params.inquiryChatId, req.body);
    eventBus?.publish(result.recipientId);
    await afterMutation(req.auth.sessionId);
    res.json({ data: result });
  });
  return router;
}
