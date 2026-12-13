import { comparePosition } from "../service.js";

// Test-only adapter: serialized transactions and rollback, never imported by app.js.
export function createMemoryRepository(seed) {
  let state = structuredClone({ messages: [], reads: [], inquiryChats: [], inquiryMessages: [],
    inquiryReads: [], events: [], attachments: [], ...seed });
  let queue = Promise.resolve();
  const participant = (chat, actor) => [chat.applicantId, chat.ownerParticipantId].includes(actor);
  return {
    snapshot: () => structuredClone(state),
    transaction(callback) {
      const operation = queue.then(async () => {
        const draft = structuredClone(state);
        const unread = (app, actor) => {
          const read = draft.reads.find((r) => r.applicationId === app && r.userId === actor);
          const target = draft.messages.find((m) => m.id === read?.lastReadMessageId);
          return draft.messages.filter((m) => m.applicationId === app && m.senderId !== actor &&
            (!target || comparePosition(m, target) > 0)).length;
        };
        const inquiryUnread = (chatId, actor) => {
          const read = draft.inquiryReads.find((r) => r.inquiryChatId === chatId && r.userId === actor);
          const target = draft.inquiryMessages.find((m) => m.id === read?.lastReadMessageId);
          return draft.inquiryMessages.filter((m) => m.inquiryChatId === chatId && m.senderId !== actor &&
            (!target || comparePosition(m, target) > 0)).length;
        };
        const tx = {
          attachmentsAvailable: async () => true,
          messageAttachments: async (kind, ids) => draft.attachments.filter((file) =>
            ids.includes(file[kind === "inquiry" ? "inquiryMessageId" : "applicationMessageId"])),
          getAttachments: async (ids) => draft.attachments.filter((file) => ids.includes(file.id)),
          pendingAttachments: async (scope, actor) => draft.attachments.filter((file) => file.uploaderId === actor &&
            (!scope.applicationId || file.applicationId === scope.applicationId) && (!scope.inquiryChatId || file.inquiryChatId === scope.inquiryChatId) &&
            !file.applicationMessageId && !file.inquiryMessageId).slice(0, 5),
          countPendingAttachments: async (scope, actor) => draft.attachments.filter((file) => file.uploaderId === actor &&
            (!scope.applicationId || file.applicationId === scope.applicationId) && (!scope.inquiryChatId || file.inquiryChatId === scope.inquiryChatId) &&
            !file.applicationMessageId && !file.inquiryMessageId).length,
          insertAttachment: async (data) => { draft.attachments.push(data); return data; },
          bindAttachments: async (ids, kind, messageId) => {
            for (const file of draft.attachments.filter((item) => ids.includes(item.id))) file[kind === "inquiry" ? "inquiryMessageId" : "applicationMessageId"] = messageId;
          },
          deleteAttachment: async (fileId) => { draft.attachments = draft.attachments.filter((file) => file.id !== fileId); },
          getReadPosition: async (app, actor) => {
            const read = draft.reads.find((r) => r.applicationId === app && r.userId === actor);
            return draft.messages.find((m) => m.applicationId === app && m.id === read?.lastReadMessageId) ?? null;
          },
          getInquiryReadPosition: async (chatId, actor) => {
            const read = draft.inquiryReads.find((r) => r.inquiryChatId === chatId && r.userId === actor);
            return draft.inquiryMessages.find((m) => m.inquiryChatId === chatId && m.id === read?.lastReadMessageId) ?? null;
          },
          getConversation: async (app) => draft.conversations.find((c) => c.id === app),
          getInquiryConversation: async (chatId) => {
            const chat = draft.inquiryChats.find((c) => c.id === chatId);
            if (!chat) return null;
            const project = draft.projects.find((item) => item.id === chat.projectId);
            return { ...chat, projectTitle: project?.title, projectStatus: project?.lifecycleStatus };
          },
          openProjectInquiryChat: async (input) => {
            const project = draft.projects.find((item) => item.id === input.projectId);
            if (!project) throw Object.assign(new Error("not found"), { code: "PROJECT_NOT_FOUND" });
            if (project.lifecycleStatus !== "active") throw Object.assign(new Error("closed"), { code: "CHAT_READ_ONLY" });
            const allowed = project.ownerId === input.participantId || draft.projectMembers?.some((member) =>
              member.projectId === input.projectId && member.userId === input.participantId);
            const peer = draft.users.find((item) => item.id === input.participantId);
            if (!allowed || peer?.status !== "ACTIVE") throw Object.assign(new Error("forbidden"), { code: "FORBIDDEN" });
            let chat = draft.inquiryChats.find((item) => item.projectId === input.projectId &&
              item.requesterId === input.requesterId && item.participantId === input.participantId);
            if (!chat) { chat = input; draft.inquiryChats.push(chat); }
            return { ...chat, projectTitle: project.title };
          },
          getUser: async (actor) => draft.users.find((u) => u.id === actor),
          getMessage: async (messageId) => draft.messages.find((m) => m.id === messageId),
          getInquiryMessage: async (messageId) => draft.inquiryMessages.find((m) => m.id === messageId),
          findRetry: async (app, actor, clientId) => draft.messages.find((m) =>
            m.applicationId === app && m.senderId === actor && m.clientMessageId === clientId),
          findInquiryRetry: async (chatId, actor, clientId) => draft.inquiryMessages.find((m) =>
            m.inquiryChatId === chatId && m.senderId === actor && m.clientMessageId === clientId),
          listConversations: async (actor, { before, take }) => draft.conversations
            .filter((c) => participant(c, actor) && (!before || comparePosition(c, before) < 0))
            .sort((a, b) => comparePosition(b, a)).slice(0, take),
          listChatSummaries: async (actor, { before, take }) => {
            const applications = draft.conversations.filter((c) => participant(c, actor) && (!before || comparePosition(c, before) < 0))
              .map((c) => {
                const peerId = c.applicantId === actor ? c.ownerParticipantId : c.applicantId;
                const latest = draft.messages.filter((m) => m.applicationId === c.id).sort((a, b) => comparePosition(b, a))[0];
                return { id: c.id, createdAt: c.createdAt, kind: "application", applicationId: c.id,
                  project: { id: c.projectId, title: c.projectTitle },
                  participant: { id: peerId, nickname: draft.users.find((u) => u.id === peerId)?.nickname ?? "(알 수 없음)" },
                  lastMessage: latest ?? null, unreadCount: unread(c.id, actor) };
              });
            const inquiries = draft.inquiryChats.filter((c) => [c.requesterId, c.participantId].includes(actor) && (!before || comparePosition(c, before) < 0))
              .map((c) => {
                const peerId = c.requesterId === actor ? c.participantId : c.requesterId;
                const latest = draft.inquiryMessages.filter((m) => m.inquiryChatId === c.id).sort((a, b) => comparePosition(b, a))[0];
                return { id: c.id, createdAt: c.createdAt, kind: "inquiry", inquiryChatId: c.id,
                  project: { id: c.projectId, title: c.projectTitle },
                  participant: { id: peerId, nickname: draft.users.find((u) => u.id === peerId)?.nickname ?? "(알 수 없음)" },
                  lastMessage: latest ?? null, unreadCount: inquiryUnread(c.id, actor) };
              });
            return [...applications, ...inquiries].sort((a, b) => comparePosition(b, a)).slice(0, take);
          },
          listMessages: async (app, { before, take }) => draft.messages
            .filter((m) => m.applicationId === app && (!before || comparePosition(m, before) < 0))
            .sort((a, b) => comparePosition(b, a)).slice(0, take),
          listInquiryMessages: async (chatId, { before, take }) => draft.inquiryMessages
            .filter((m) => m.inquiryChatId === chatId && (!before || comparePosition(m, before) < 0))
            .sort((a, b) => comparePosition(b, a)).slice(0, take),
          insertMessage: async (message) => {
            const previous = draft.messages.filter((m) => m.applicationId === message.applicationId)
              .sort((a, b) => comparePosition(b, a))[0];
            if (previous && message.createdAt <= previous.createdAt) {
              message.createdAt = new Date(Date.parse(previous.createdAt) + 1).toISOString();
            }
            draft.messages.push(message);
            return message;
          },
          insertInquiryMessage: async (message) => {
            const previous = draft.inquiryMessages.filter((m) => m.inquiryChatId === message.inquiryChatId)
              .sort((a, b) => comparePosition(b, a))[0];
            if (previous && message.createdAt <= previous.createdAt) {
              message.createdAt = new Date(Date.parse(previous.createdAt) + 1).toISOString();
            }
            draft.inquiryMessages.push(message);
            return message;
          },
          appendEvent: async (event) => { draft.events.push(event); },
          advanceRead: async (app, actor, target, readAt) => {
            let read = draft.reads.find((r) => r.applicationId === app && r.userId === actor);
            const current = draft.messages.find((m) => m.id === read?.lastReadMessageId);
            if (!current || comparePosition(target, current) > 0) {
              if (!read) { read = { applicationId: app, userId: actor }; draft.reads.push(read); }
              Object.assign(read, { lastReadMessageId: target.id, readAt });
            }
            return { lastReadMessageId: read.lastReadMessageId, readAt: read.readAt };
          },
          advanceInquiryRead: async (chatId, actor, target, readAt) => {
            let read = draft.inquiryReads.find((r) => r.inquiryChatId === chatId && r.userId === actor);
            const current = draft.inquiryMessages.find((m) => m.id === read?.lastReadMessageId);
            if (!current || comparePosition(target, current) > 0) {
              if (!read) { read = { inquiryChatId: chatId, userId: actor }; draft.inquiryReads.push(read); }
              Object.assign(read, { lastReadMessageId: target.id, readAt });
            }
            return { lastReadMessageId: read.lastReadMessageId, readAt: read.readAt };
          },
          countUnread: async (app, actor) => unread(app, actor),
          countInquiryUnread: async (chatId, actor) => inquiryUnread(chatId, actor),
          countAllUnread: async (actor) => draft.conversations.filter((c) => participant(c, actor))
            .reduce((sum, c) => sum + unread(c.id, actor), 0) +
            draft.inquiryChats.filter((c) => [c.requesterId, c.participantId].includes(actor))
              .reduce((sum, c) => sum + inquiryUnread(c.id, actor), 0),
        };
        const result = await callback(tx);
        state = draft;
        return structuredClone(result);
      });
      queue = operation.catch(() => {});
      return operation;
    },
  };
}
