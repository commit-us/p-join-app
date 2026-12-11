import { comparePosition } from "../service.js";

// Test-only adapter: serialized transactions and rollback, never imported by app.js.
export function createMemoryRepository(seed) {
  let state = structuredClone({ messages: [], reads: [], events: [], ...seed });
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
        const tx = {
          getConversation: async (app) => draft.conversations.find((c) => c.id === app),
          getUser: async (actor) => draft.users.find((u) => u.id === actor),
          getMessage: async (messageId) => draft.messages.find((m) => m.id === messageId),
          findRetry: async (app, actor, clientId) => draft.messages.find((m) =>
            m.applicationId === app && m.senderId === actor && m.clientMessageId === clientId),
          listConversations: async (actor, { before, take }) => draft.conversations
            .filter((c) => participant(c, actor) && (!before || comparePosition(c, before) < 0))
            .sort((a, b) => comparePosition(b, a)).slice(0, take),
          listMessages: async (app, { before, take }) => draft.messages
            .filter((m) => m.applicationId === app && (!before || comparePosition(m, before) < 0))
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
          countUnread: async (app, actor) => unread(app, actor),
          countAllUnread: async (actor) => draft.conversations.filter((c) => participant(c, actor))
            .reduce((sum, c) => sum + unread(c.id, actor), 0),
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
