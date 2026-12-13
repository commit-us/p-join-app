const id = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function createPreviewClient() {
  const me = { id: id(1), nickname: "가상 지원자" };
  const peer = { id: id(2), nickname: "가상 공고주" };
  const chats = [3, 4].map((n) => ({ applicationId: id(n), participant: peer,
    project: { id: id(n + 10), title: n === 3 ? "[목] 모집 중 프로젝트" : "[목] 종료 프로젝트 · 읽기 전용" }, unreadCount: 1 }));
  const messages = new Map(chats.map((chat, i) => [chat.applicationId, [{ id: id(20 + i),
    applicationId: chat.applicationId, senderId: peer.id, sender: peer,
    body: "가상 지원 건의 대화입니다. 실제 계정과 연결되지 않습니다.", createdAt: "2026-12-08T00:00:00.000Z" }]]));
  let failNext = false;
  const copy = (value) => structuredClone(value);
  const chatFor = (app) => {
    const chat = chats.find((item) => item.applicationId === app);
    if (!chat) throw Object.assign(new Error("가상 지원 건이 없습니다."), { status: 404 });
    return chat;
  };
  return {
    failNextSend() { failNext = true; },
    async currentUser() { return copy(me); },
    async listChats() { return { items: copy(chats.map((chat) => ({ ...chat, lastMessage: messages.get(chat.applicationId).at(-1) }))), nextCursor: null }; },
    async listMessages(app) { chatFor(app); return { items: copy(messages.get(app)), nextCursor: null }; },
    async unread() { return { unreadCount: chats.reduce((sum, chat) => sum + chat.unreadCount, 0) }; },
    async read(app) { chatFor(app).unreadCount = 0; return { unreadCount: 0 }; },
    async send(app, payload) {
      chatFor(app);
      const rows = messages.get(app);
      const existing = rows.find((row) => row.clientMessageId === payload.clientMessageId);
      if (existing) {
        if (existing.body !== payload.body) throw Object.assign(new Error("재시도 본문이 다릅니다."), { status: 409 });
        return copy(existing);
      }
      if (app === id(4)) throw Object.assign(new Error("가상 읽기 전용 대화입니다."), { code: "CHAT_READ_ONLY", status: 409 });
      if (failNext) { failNext = false; throw new Error("미리보기에서 전송을 한 번 실패시켰습니다. 재시도하세요."); }
      const message = { ...payload, id: crypto.randomUUID(), applicationId: app, senderId: me.id, sender: me, createdAt: new Date().toISOString() };
      rows.push(message);
      return copy(message);
    },
  };
}
