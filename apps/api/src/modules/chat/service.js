import { randomUUID } from "node:crypto";
import { ApiError } from "../../errors.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = (status, code, message) => { throw new ApiError(status, code, message); };
const invalid = () => fail(400, "INVALID_INPUT", "채팅 입력값을 확인해 주세요.");
function id(value) {
  if (typeof value !== "string" || !uuid.test(value)) invalid();
  return value.toLowerCase();
}
function fields(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !allowed.includes(key))) invalid();
}
export function comparePosition(a, b) {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}
function pagination(input = {}, scope) {
  fields(input, ["limit", "before"]);
  const limit = input.limit === undefined ? 30 : Number(input.limit);
  if ((input.limit !== undefined && !["string", "number"].includes(typeof input.limit)) ||
      !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      (typeof input.limit === "string" && !/^\d+$/.test(input.limit))) {
    fail(400, "INVALID_LIMIT", "limit은 1~100 정수여야 합니다.");
  }
  let before;
  if (input.before !== undefined) {
    try {
      if (typeof input.before !== "string" || input.before.length > 1024) throw new Error();
      before = JSON.parse(Buffer.from(input.before, "base64url").toString("utf8"));
      if (before.scope !== scope || !uuid.test(before.id) ||
          (before.pinnedAt !== undefined && before.pinnedAt !== null && (typeof before.pinnedAt !== "string" || new Date(before.pinnedAt).toISOString() !== before.pinnedAt)) ||
          typeof before.createdAt !== "string" ||
          new Date(before.createdAt).toISOString() !== before.createdAt) throw new Error();
    } catch {
      fail(400, "INVALID_CURSOR", "커서가 올바르지 않습니다.");
    }
  }
  return { limit, before };
}
function cursor(scope, row) {
  return Buffer.from(JSON.stringify({ scope, id: row.id, createdAt: row.createdAt, pinnedAt: row.pinnedAt ?? null })).toString("base64url");
}
async function conversation(tx, applicationId, actorId, allowLeft = false) {
  const chat = await tx.getConversation(applicationId);
  if (!chat) fail(404, "APPLICATION_NOT_FOUND", "지원 건을 찾을 수 없습니다.");
  // Never substitute Project.ownerId when this parent contract is unavailable.
  if (!chat.ownerParticipantId || !chat.applicantId) {
    fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "채팅 참여자 계약이 준비되지 않았습니다.");
  }
  if (![chat.applicantId, chat.ownerParticipantId].includes(actorId)) {
    fail(403, "FORBIDDEN", "접근 권한이 없습니다.");
  }
  return { ...chat, ...await chatState(tx, { applicationId }, actorId, allowLeft) };
}
async function inquiryConversation(tx, inquiryChatId, actorId, allowLeft = false) {
  const chat = await tx.getInquiryConversation(inquiryChatId);
  if (!chat) fail(404, "INQUIRY_CHAT_NOT_FOUND", "프로젝트 문의 대화를 찾을 수 없습니다.");
  if (![chat.requesterId, chat.participantId].includes(actorId)) {
    fail(403, "FORBIDDEN", "접근 권한이 없습니다.");
  }
  return { ...chat, ...await chatState(tx, { inquiryChatId }, actorId, allowLeft) };
}
async function chatState(tx, scope, actor, allowLeft) {
  const state = await tx.getChatState(scope, actor);
  if (state.leftAt && !allowLeft) fail(410, "CHAT_LEFT", "이미 나간 채팅방입니다.");
  return state;
}
function ensureOpen(chat) {
  if (chat.closedAt) fail(409, "CHAT_READ_ONLY", "상대방이 채팅을 종료했습니다. 이전 기록만 확인할 수 있습니다.");
}
const lifecycle = (chat) => ({ closedAt: chat.closedAt, closedById: chat.closedById });
async function publicUser(tx, userId) {
  const user = await tx.getUser(userId);
  if (!user || user.status === "WITHDRAWN") return { id: userId, nickname: "(알 수 없음)", avatarUrl: null };
  return { id: userId, nickname: user.nickname, avatarUrl: user.avatarUrl ?? null };
}
async function messageResult(tx, message) {
  return { id: message.id, applicationId: message.applicationId, senderId: message.senderId,
    clientMessageId: message.clientMessageId, body: message.body, createdAt: message.createdAt,
    sender: await publicUser(tx, message.senderId), attachments: (message.attachments ?? []).map(attachmentResult) };
}
async function inquiryMessageResult(tx, message) {
  return { id: message.id, conversationType: "inquiry", inquiryChatId: message.inquiryChatId,
    senderId: message.senderId, clientMessageId: message.clientMessageId, body: message.body,
    createdAt: message.createdAt, sender: await publicUser(tx, message.senderId), attachments: (message.attachments ?? []).map(attachmentResult) };
}
function identity(actorId) {
  if (!actorId) fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  return id(actorId);
}

function delivery(message, actor, readPosition, ownReadPosition) {
  if (message.senderId !== actor) return { ...message,
    readByMe: Boolean(ownReadPosition && comparePosition(message, ownReadPosition) <= 0) };
  const read = Boolean(readPosition && comparePosition(message, readPosition) <= 0);
  return { ...message, deliveryState: read ? "read" : "sent", recipientCount: 1, unreadCount: read ? 0 : 1 };
}

function attachmentResult(file) {
  return { id: file.id, name: file.originalName, mediaType: file.mediaType, sizeBytes: file.sizeBytes };
}
function attachmentIds(input) {
  const ids = input.attachmentIds ?? [];
  if (!Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length) invalid();
  return ids.map(id);
}
async function withAttachments(tx, rows, kind) {
  const files = await tx.messageAttachments(kind, rows.map((row) => row.id));
  const field = kind === "inquiry" ? "inquiryMessageId" : "applicationMessageId";
  return rows.map((row) => ({ ...row, attachments: files.filter((file) => file[field] === row.id) }));
}
async function pendingAttachments(tx, ids, actor, scope) {
  if (!ids.length) return [];
  const files = await tx.getAttachments(ids);
  if (files.length !== ids.length || files.some((file) => file.uploaderId !== actor ||
    (scope.applicationId ? file.applicationId !== scope.applicationId : file.inquiryChatId !== scope.inquiryChatId) ||
    file.applicationMessageId || file.inquiryMessageId)) invalid();
  return files;
}
async function attachmentConversation(tx, actor, scope, write = false) {
  const chat = scope.applicationId ? await conversation(tx, scope.applicationId, actor)
    : await inquiryConversation(tx, scope.inquiryChatId, actor);
  if (write) ensureOpen(chat);
  if (write && (chat.projectStatus !== "active" || (scope.applicationId && !["pending", "approved"].includes(chat.applicationStatus)))) {
    fail(409, "CHAT_READ_ONLY", "현재 대화는 읽기 전용입니다.");
  }
  return chat;
}
function attachmentScope(target) {
  fields(target, ["applicationId", "inquiryChatId"]);
  if (Boolean(target.applicationId) === Boolean(target.inquiryChatId)) invalid();
  return target.applicationId ? { applicationId: id(target.applicationId) } : { inquiryChatId: id(target.inquiryChatId) };
}

// See repository.md. All callbacks run in one consistent transaction.
export function createChatService(repository, { now = () => new Date(), newId = randomUUID } = {}) {
  if (typeof repository?.transaction !== "function") throw new TypeError("Chat repository required");
  return {
    async leaveChat(actorId, target) {
      const actor = identity(actorId), scope = attachmentScope(target);
      return repository.transaction(async (tx) => {
        const chat = scope.applicationId ? await conversation(tx, scope.applicationId, actor, true)
          : await inquiryConversation(tx, scope.inquiryChatId, actor, true);
        await tx.leaveChat(scope, actor, now().toISOString());
        const recipientIds = scope.applicationId ? [chat.applicantId, chat.ownerParticipantId] : [chat.requesterId, chat.participantId];
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "chat.closed.v1",
          key: scope.applicationId ?? scope.inquiryChatId, ...scope, recipientIds, schemaVersion: 1 });
        return { left: true, recipientIds };
      }, scope);
    },
    async pinChat(actorId, target, input) {
      const actor = identity(actorId), scope = attachmentScope(target);
      fields(input, ["pinned"]);
      if (typeof input.pinned !== "boolean") invalid();
      return repository.transaction(async (tx) => {
        if (scope.applicationId) await conversation(tx, scope.applicationId, actor);
        else await inquiryConversation(tx, scope.inquiryChatId, actor);
        await tx.pinChat(scope, actor, input.pinned, now().toISOString());
        return { pinned: input.pinned };
      }, scope);
    },
    async resolveApplicationChat(actorId, applicationId) {
      const actor = identity(actorId), app = id(applicationId);
      return repository.transaction(async (tx) => {
        const chat = await conversation(tx, app, actor);
        const peer = chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId;
        const inquiryId = await tx.findExistingInquiry(chat.projectId, actor, peer);
        if (inquiryId) {
          const inquiry = await inquiryConversation(tx, inquiryId, actor);
          return { kind: "inquiry", inquiryChatId: inquiryId, ...lifecycle(inquiry),
            project: { id: chat.projectId, title: chat.projectTitle }, participant: await publicUser(tx, peer) };
        }
        return { kind: "application", applicationId: app, ...lifecycle(chat),
          project: { id: chat.projectId, title: chat.projectTitle }, participant: await publicUser(tx, peer) };
      });
    },
    async pendingAttachments(actorId, target) {
      const actor = identity(actorId), scope = attachmentScope(target);
      return repository.transaction(async (tx) => {
        await attachmentConversation(tx, actor, scope);
        return { items: (await tx.pendingAttachments(scope, actor)).map(attachmentResult) };
      });
    },
    async authorizeAttachment(actorId, target) {
      const actor = identity(actorId), scope = attachmentScope(target);
      return repository.transaction((tx) => attachmentConversation(tx, actor, scope, true));
    },
    async saveAttachment(actorId, target, metadata) {
      const actor = identity(actorId), scope = attachmentScope(target);
      return repository.transaction(async (tx) => {
        await attachmentConversation(tx, actor, scope, true);
        if ((await tx.countPendingAttachments(scope, actor)) >= 5) fail(409, "ATTACHMENT_LIMIT", "대화별 미전송 첨부는 최대 5개입니다.");
        return attachmentResult(await tx.insertAttachment({ id: newId(), uploaderId: actor, ...scope, ...metadata, createdAt: now() }));
      }, scope);
    },
    async getAttachment(actorId, target, attachmentId) {
      const actor = identity(actorId), scope = attachmentScope(target), fileId = id(attachmentId);
      return repository.transaction(async (tx) => {
        await attachmentConversation(tx, actor, scope);
        const file = (await tx.getAttachments([fileId]))[0];
        if (!file || (scope.applicationId ? file.applicationId !== scope.applicationId : file.inquiryChatId !== scope.inquiryChatId) ||
          (!file.applicationMessageId && !file.inquiryMessageId && file.uploaderId !== actor)) fail(404, "NOT_FOUND", "첨부파일을 찾을 수 없습니다.");
        return file;
      });
    },
    async removeAttachment(actorId, target, attachmentId) {
      const actor = identity(actorId), scope = attachmentScope(target), fileId = id(attachmentId);
      return repository.transaction(async (tx) => {
        await attachmentConversation(tx, actor, scope);
        const file = (await tx.getAttachments([fileId]))[0];
        if (!file || file.uploaderId !== actor || (scope.applicationId ? file.applicationId !== scope.applicationId : file.inquiryChatId !== scope.inquiryChatId)) fail(404, "NOT_FOUND", "첨부파일을 찾을 수 없습니다.");
        if (file.applicationMessageId || file.inquiryMessageId) fail(409, "ATTACHMENT_ALREADY_SENT", "전송한 첨부는 여기서 삭제할 수 없습니다.");
        await tx.deleteAttachment(fileId);
        return file.storageKey;
      }, scope);
    },
    async listChats(actorId, query = {}) {
      const actor = identity(actorId);
      const scope = `chats:${actor}`;
      const page = pagination(query, scope);
      return repository.transaction(async (tx) => {
        if (tx.listChatSummaries) {
          const rows = await tx.listChatSummaries(actor, { ...page, take: page.limit + 1 });
          return { items: rows.slice(0, page.limit).map(({ createdAt: _createdAt, id: _id, ...chat }) => chat),
            nextCursor: rows.length > page.limit ? cursor(scope, rows[page.limit - 1]) : null };
        }
        const rows = await tx.listConversations(actor, { ...page, take: page.limit + 1 });
        const items = [];
        for (const row of rows.slice(0, page.limit)) {
          const chat = await conversation(tx, row.id, actor);
          const peer = chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId;
          const latest = (await tx.listMessages(row.id, { take: 1 }))[0];
          items.push({ kind: "application", applicationId: row.id, project: { id: chat.projectId, title: chat.projectTitle },
            participant: await publicUser(tx, peer),
            lastMessage: latest ? await messageResult(tx, latest) : null,
            unreadCount: await tx.countUnread(row.id, actor) });
        }
        return { items, nextCursor: rows.length > page.limit ? cursor(scope, rows[page.limit - 1]) : null };
      });
    },
    async openProjectInquiryChat(actorId, projectId, participantId) {
      const actor = identity(actorId), project = id(projectId), participant = id(participantId);
      if (actor === participant) fail(400, "INVALID_INPUT", "자기 자신에게 문의할 수 없습니다.");
      return repository.transaction(async (tx) => {
        const existingId = await tx.findExistingInquiry(project, actor, participant);
        if (!existingId) {
          const application = await tx.findExistingApplication(project, actor, participant);
          if (application) {
            const chat = await conversation(tx, application, actor);
            const latest = (await tx.listMessages(application, { take: 1 }))[0];
            return { kind: "application", applicationId: application, ...lifecycle(chat),
              project: { id: chat.projectId, title: chat.projectTitle }, participant: await publicUser(tx, participant),
              lastMessage: latest ? await messageResult(tx, latest) : null, unreadCount: await tx.countUnread(application, actor) };
          }
        }
        const chat = existingId ? await inquiryConversation(tx, existingId, actor)
          : await tx.openProjectInquiryChat({ id: newId(), projectId: project,
            requesterId: actor, participantId: participant, createdAt: now().toISOString() });
        const state = await chatState(tx, { inquiryChatId: chat.id }, actor);
        const peerId = chat.requesterId === actor ? chat.participantId : chat.requesterId;
        const latest = (await tx.listInquiryMessages(chat.id, { take: 1 }))[0];
        return { kind: "inquiry", inquiryChatId: chat.id, ...lifecycle(state),
          project: { id: chat.projectId, title: chat.projectTitle },
          participant: await publicUser(tx, peerId),
          lastMessage: latest ? await inquiryMessageResult(tx, latest) : null,
          unreadCount: await tx.countInquiryUnread(chat.id, actor) };
      }, { projectId: project });
    },
    async listMessages(actorId, applicationId, query = {}) {
      const actor = identity(actorId), app = id(applicationId);
      const page = pagination(query, app);
      return repository.transaction(async (tx) => {
        const chat = await conversation(tx, app, actor);
        const peer = chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId;
        const read = await tx.getReadPosition(app, peer);
        const ownRead = await tx.getReadPosition(app, actor);
        const rows = await tx.listMessages(app, { ...page, take: page.limit + 1 });
        const selected = await withAttachments(tx, rows.slice(0, page.limit), "application");
        return { ...lifecycle(chat), attachmentsAvailable: await tx.attachmentsAvailable(), items: await Promise.all([...selected].reverse().map(async (row) => delivery(await messageResult(tx, row), actor, read, ownRead))),
          nextCursor: rows.length > page.limit ? cursor(app, selected.at(-1)) : null };
      });
    },
    async listInquiryMessages(actorId, inquiryChatId, query = {}) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      const scope = `inquiry:${chatId}`;
      const page = pagination(query, scope);
      return repository.transaction(async (tx) => {
        const chat = await inquiryConversation(tx, chatId, actor);
        const peer = chat.requesterId === actor ? chat.participantId : chat.requesterId;
        const read = await tx.getInquiryReadPosition(chatId, peer);
        const ownRead = await tx.getInquiryReadPosition(chatId, actor);
        const rows = await tx.listInquiryMessages(chatId, { ...page, take: page.limit + 1 });
        const selected = await withAttachments(tx, rows.slice(0, page.limit), "inquiry");
        return { ...lifecycle(chat), attachmentsAvailable: await tx.attachmentsAvailable(), items: await Promise.all([...selected].reverse().map(async (row) => delivery(await inquiryMessageResult(tx, row), actor, read, ownRead))),
          nextCursor: rows.length > page.limit ? cursor(scope, selected.at(-1)) : null };
      });
    },
    async sendMessage(actorId, applicationId, input) {
      const actor = identity(actorId), app = id(applicationId);
      fields(input, ["clientMessageId", "body", "attachmentIds"]);
      const ids = attachmentIds(input);
      if (ids.length && typeof input.body === "string" && !input.body.trim()) input = { ...input, body: "첨부파일" };
      const clientMessageId = id(input.clientMessageId);
      if (typeof input.body !== "string" || !input.body.trim()) invalid();
      return repository.transaction(async (tx) => {
        const chat = await conversation(tx, app, actor);
        const existing = await tx.findRetry(app, actor, clientMessageId);
        if (existing) {
          if (existing.body !== input.body) fail(409, "IDEMPOTENCY_CONFLICT", "같은 재시도 키의 본문이 다릅니다.");
          const message = (await withAttachments(tx, [existing], "application"))[0];
          if (JSON.stringify(message.attachments.map((file) => file.id).sort()) !== JSON.stringify([...ids].sort())) fail(409, "IDEMPOTENCY_CONFLICT", "재시도 첨부가 다릅니다.");
          return { created: false, message: await messageResult(tx, message) };
        }
        ensureOpen(chat);
        if (!["pending", "approved"].includes(chat.applicationStatus) || chat.projectStatus !== "active") {
          fail(409, "CHAT_READ_ONLY", "현재 대화에서는 메시지를 보낼 수 없습니다.");
        }
        const peer = chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId;
        if ((await tx.getUser(peer))?.status === "WITHDRAWN") {
          fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "탈퇴 후 전송 정책 확인이 필요합니다.");
        }
        const files = await pendingAttachments(tx, ids, actor, { applicationId: app });
        const message = await tx.insertMessage({ id: newId(), applicationId: app, senderId: actor,
          clientMessageId, body: input.body, createdAt: now().toISOString() });
        await tx.bindAttachments(ids, "application", message.id);
        message.attachments = files;
        // A configured common Outbox adapter writes in this transaction. Without
        // that contract the DB message is saved, with no event delivery claim.
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "chat.message.created.v1", key: app,
          messageId: message.id, applicationId: app, senderId: actor,
          recipientIds: [actor, peer], createdAt: message.createdAt, schemaVersion: 1 });
        return { created: true, recipientId: peer, message: await messageResult(tx, message) };
      }, { applicationId: app });
    },
    async sendInquiryMessage(actorId, inquiryChatId, input) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      fields(input, ["clientMessageId", "body", "attachmentIds"]);
      const ids = attachmentIds(input);
      if (ids.length && typeof input.body === "string" && !input.body.trim()) input = { ...input, body: "첨부파일" };
      const clientMessageId = id(input.clientMessageId);
      if (typeof input.body !== "string" || !input.body.trim()) invalid();
      return repository.transaction(async (tx) => {
        const chat = await inquiryConversation(tx, chatId, actor);
        const existing = await tx.findInquiryRetry(chatId, actor, clientMessageId);
        if (existing) {
          if (existing.body !== input.body) fail(409, "IDEMPOTENCY_CONFLICT", "같은 재시도 키의 본문이 다릅니다.");
          const message = (await withAttachments(tx, [existing], "inquiry"))[0];
          if (JSON.stringify(message.attachments.map((file) => file.id).sort()) !== JSON.stringify([...ids].sort())) fail(409, "IDEMPOTENCY_CONFLICT", "재시도 첨부가 다릅니다.");
          return { created: false, message: await inquiryMessageResult(tx, message) };
        }
        ensureOpen(chat);
        if (chat.projectStatus !== "active") fail(409, "CHAT_READ_ONLY", "모집이 종료되어 메시지를 보낼 수 없습니다.");
        const peer = chat.requesterId === actor ? chat.participantId : chat.requesterId;
        if ((await tx.getUser(peer))?.status === "WITHDRAWN") {
          fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "탈퇴 후 전송 정책 확인이 필요합니다.");
        }
        const files = await pendingAttachments(tx, ids, actor, { inquiryChatId: chatId });
        const message = await tx.insertInquiryMessage({ id: newId(), inquiryChatId: chatId,
          senderId: actor, clientMessageId, body: input.body, createdAt: now().toISOString() });
        await tx.bindAttachments(ids, "inquiry", message.id);
        message.attachments = files;
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "project.inquiry.message.created.v1",
          key: chatId, messageId: message.id, inquiryChatId: chatId, senderId: actor,
          recipientIds: [actor, peer], createdAt: message.createdAt, schemaVersion: 1 });
        return { created: true, recipientId: peer, message: await inquiryMessageResult(tx, message) };
      }, { inquiryChatId: chatId });
    },
    async markRead(actorId, applicationId, input) {
      const actor = identity(actorId), app = id(applicationId);
      fields(input, ["lastReadMessageId"]);
      const messageId = id(input.lastReadMessageId);
      return repository.transaction(async (tx) => {
        const chat = await conversation(tx, app, actor);
        const target = await tx.getMessage(messageId);
        if (!target || target.applicationId !== app) invalid();
        const position = await tx.advanceRead(app, actor, target, now().toISOString());
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "chat.read.updated.v1", key: app,
          applicationId: app, messageId, recipientIds: [actor, chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId], schemaVersion: 1 });
        return { applicationId: app, recipientId: chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId,
          ...position, unreadCount: await tx.countUnread(app, actor) };
      }, { applicationId: app });
    },
    async markInquiryRead(actorId, inquiryChatId, input) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      fields(input, ["lastReadMessageId"]);
      const messageId = id(input.lastReadMessageId);
      return repository.transaction(async (tx) => {
        const chat = await inquiryConversation(tx, chatId, actor);
        const target = await tx.getInquiryMessage(messageId);
        if (!target || target.inquiryChatId !== chatId) invalid();
        const position = await tx.advanceInquiryRead(chatId, actor, target, now().toISOString());
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "chat.read.updated.v1", key: chatId,
          inquiryChatId: chatId, messageId, recipientIds: [actor, chat.requesterId === actor ? chat.participantId : chat.requesterId], schemaVersion: 1 });
        return { inquiryChatId: chatId, recipientId: chat.requesterId === actor ? chat.participantId : chat.requesterId,
          ...position, unreadCount: await tx.countInquiryUnread(chatId, actor) };
      }, { inquiryChatId: chatId });
    },
    async unreadCount(actorId, query = {}) {
      const actor = identity(actorId);
      const projectId = query.projectId === undefined ? null : id(query.projectId);
      return repository.transaction(async (tx) => ({ unreadCount: await tx.countAllUnread(actor, projectId) }));
    },
  };
}
