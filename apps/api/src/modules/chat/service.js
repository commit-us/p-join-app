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
          typeof before.createdAt !== "string" ||
          new Date(before.createdAt).toISOString() !== before.createdAt) throw new Error();
    } catch {
      fail(400, "INVALID_CURSOR", "커서가 올바르지 않습니다.");
    }
  }
  return { limit, before };
}
function cursor(scope, row) {
  return Buffer.from(JSON.stringify({ scope, id: row.id, createdAt: row.createdAt })).toString("base64url");
}
async function conversation(tx, applicationId, actorId) {
  const chat = await tx.getConversation(applicationId);
  if (!chat) fail(404, "APPLICATION_NOT_FOUND", "지원 건을 찾을 수 없습니다.");
  // Never substitute Project.ownerId when this parent contract is unavailable.
  if (!chat.ownerParticipantId || !chat.applicantId) {
    fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "채팅 참여자 계약이 준비되지 않았습니다.");
  }
  if (![chat.applicantId, chat.ownerParticipantId].includes(actorId)) {
    fail(403, "FORBIDDEN", "접근 권한이 없습니다.");
  }
  return chat;
}
async function inquiryConversation(tx, inquiryChatId, actorId) {
  const chat = await tx.getInquiryConversation(inquiryChatId);
  if (!chat) fail(404, "INQUIRY_CHAT_NOT_FOUND", "프로젝트 문의 대화를 찾을 수 없습니다.");
  if (![chat.requesterId, chat.participantId].includes(actorId)) {
    fail(403, "FORBIDDEN", "접근 권한이 없습니다.");
  }
  return chat;
}
async function publicUser(tx, userId) {
  const user = await tx.getUser(userId);
  if (!user || user.status === "WITHDRAWN") return { id: userId, nickname: "(알 수 없음)", avatarUrl: null };
  return { id: userId, nickname: user.nickname, avatarUrl: user.avatarUrl ?? null };
}
async function messageResult(tx, message) {
  return { id: message.id, applicationId: message.applicationId, senderId: message.senderId,
    clientMessageId: message.clientMessageId, body: message.body, createdAt: message.createdAt,
    sender: await publicUser(tx, message.senderId) };
}
async function inquiryMessageResult(tx, message) {
  return { id: message.id, conversationType: "inquiry", inquiryChatId: message.inquiryChatId,
    senderId: message.senderId, clientMessageId: message.clientMessageId, body: message.body,
    createdAt: message.createdAt, sender: await publicUser(tx, message.senderId) };
}
function identity(actorId) {
  if (!actorId) fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  return id(actorId);
}

// See repository.md. All callbacks run in one consistent transaction.
export function createChatService(repository, { now = () => new Date(), newId = randomUUID } = {}) {
  if (typeof repository?.transaction !== "function") throw new TypeError("Chat repository required");
  return {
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
        const chat = await tx.openProjectInquiryChat({ id: newId(), projectId: project,
          requesterId: actor, participantId: participant, createdAt: now().toISOString() });
        const peerId = chat.requesterId === actor ? chat.participantId : chat.requesterId;
        const latest = (await tx.listInquiryMessages(chat.id, { take: 1 }))[0];
        return { kind: "inquiry", inquiryChatId: chat.id,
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
        await conversation(tx, app, actor);
        const rows = await tx.listMessages(app, { ...page, take: page.limit + 1 });
        const selected = rows.slice(0, page.limit);
        return { items: await Promise.all([...selected].reverse().map((row) => messageResult(tx, row))),
          nextCursor: rows.length > page.limit ? cursor(app, selected.at(-1)) : null };
      });
    },
    async listInquiryMessages(actorId, inquiryChatId, query = {}) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      const scope = `inquiry:${chatId}`;
      const page = pagination(query, scope);
      return repository.transaction(async (tx) => {
        await inquiryConversation(tx, chatId, actor);
        const rows = await tx.listInquiryMessages(chatId, { ...page, take: page.limit + 1 });
        const selected = rows.slice(0, page.limit);
        return { items: await Promise.all([...selected].reverse().map((row) => inquiryMessageResult(tx, row))),
          nextCursor: rows.length > page.limit ? cursor(scope, selected.at(-1)) : null };
      });
    },
    async sendMessage(actorId, applicationId, input) {
      const actor = identity(actorId), app = id(applicationId);
      fields(input, ["clientMessageId", "body"]);
      const clientMessageId = id(input.clientMessageId);
      if (typeof input.body !== "string" || !input.body.trim()) invalid();
      return repository.transaction(async (tx) => {
        const chat = await conversation(tx, app, actor);
        const existing = await tx.findRetry(app, actor, clientMessageId);
        if (existing) {
          if (existing.body !== input.body) fail(409, "IDEMPOTENCY_CONFLICT", "같은 재시도 키의 본문이 다릅니다.");
          return { created: false, message: await messageResult(tx, existing) };
        }
        if (!["pending", "approved"].includes(chat.applicationStatus) || chat.projectStatus !== "active") {
          fail(409, "CHAT_READ_ONLY", "현재 대화에서는 메시지를 보낼 수 없습니다.");
        }
        const peer = chat.applicantId === actor ? chat.ownerParticipantId : chat.applicantId;
        if ((await tx.getUser(peer))?.status === "WITHDRAWN") {
          fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "탈퇴 후 전송 정책 확인이 필요합니다.");
        }
        const message = await tx.insertMessage({ id: newId(), applicationId: app, senderId: actor,
          clientMessageId, body: input.body, createdAt: now().toISOString() });
        // A configured common Outbox adapter writes in this transaction. Without
        // that contract the DB message is saved, with no event delivery claim.
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "chat.message.created.v1", key: app,
          messageId: message.id, applicationId: app, senderId: actor,
          createdAt: message.createdAt, schemaVersion: 1 });
        return { created: true, message: await messageResult(tx, message) };
      }, { applicationId: app });
    },
    async sendInquiryMessage(actorId, inquiryChatId, input) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      fields(input, ["clientMessageId", "body"]);
      const clientMessageId = id(input.clientMessageId);
      if (typeof input.body !== "string" || !input.body.trim()) invalid();
      return repository.transaction(async (tx) => {
        const chat = await inquiryConversation(tx, chatId, actor);
        const existing = await tx.findInquiryRetry(chatId, actor, clientMessageId);
        if (existing) {
          if (existing.body !== input.body) fail(409, "IDEMPOTENCY_CONFLICT", "같은 재시도 키의 본문이 다릅니다.");
          return { created: false, message: await inquiryMessageResult(tx, existing) };
        }
        if (chat.projectStatus !== "active") fail(409, "CHAT_READ_ONLY", "모집이 종료되어 메시지를 보낼 수 없습니다.");
        const peer = chat.requesterId === actor ? chat.participantId : chat.requesterId;
        if ((await tx.getUser(peer))?.status === "WITHDRAWN") {
          fail(503, "CHAT_DEPENDENCY_UNAVAILABLE", "탈퇴 후 전송 정책 확인이 필요합니다.");
        }
        const message = await tx.insertInquiryMessage({ id: newId(), inquiryChatId: chatId,
          senderId: actor, clientMessageId, body: input.body, createdAt: now().toISOString() });
        if (tx.appendEvent) await tx.appendEvent({ eventId: newId(), type: "project.inquiry.message.created.v1",
          key: chatId, messageId: message.id, inquiryChatId: chatId, senderId: actor,
          createdAt: message.createdAt, schemaVersion: 1 });
        return { created: true, message: await inquiryMessageResult(tx, message) };
      }, { inquiryChatId: chatId });
    },
    async markRead(actorId, applicationId, input) {
      const actor = identity(actorId), app = id(applicationId);
      fields(input, ["lastReadMessageId"]);
      const messageId = id(input.lastReadMessageId);
      return repository.transaction(async (tx) => {
        await conversation(tx, app, actor);
        const target = await tx.getMessage(messageId);
        if (!target || target.applicationId !== app) invalid();
        const position = await tx.advanceRead(app, actor, target, now().toISOString());
        return { applicationId: app, ...position, unreadCount: await tx.countUnread(app, actor) };
      }, { applicationId: app });
    },
    async markInquiryRead(actorId, inquiryChatId, input) {
      const actor = identity(actorId), chatId = id(inquiryChatId);
      fields(input, ["lastReadMessageId"]);
      const messageId = id(input.lastReadMessageId);
      return repository.transaction(async (tx) => {
        await inquiryConversation(tx, chatId, actor);
        const target = await tx.getInquiryMessage(messageId);
        if (!target || target.inquiryChatId !== chatId) invalid();
        const position = await tx.advanceInquiryRead(chatId, actor, target, now().toISOString());
        return { inquiryChatId: chatId, ...position, unreadCount: await tx.countInquiryUnread(chatId, actor) };
      }, { inquiryChatId: chatId });
    },
    async unreadCount(actorId) {
      const actor = identity(actorId);
      return repository.transaction(async (tx) => ({ unreadCount: await tx.countAllUnread(actor) }));
    },
  };
}
