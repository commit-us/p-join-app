export const OPEN_SUPPORT_CHAT = "pjoin:open-support-chat";

// Resolve only conversations the server has already authorized for this session.
// A user ID or project ID is never substituted for an application ID.
export async function listProjectChats(client, projectId) {
  const items = [];
  const seen = new Set();
  let before;
  do {
    const page = await client.listChats(before);
    items.push(...page.items.filter((chat) => chat.project.id === projectId));
    before = page.nextCursor;
    if (before && seen.has(before)) throw new Error("대화 목록을 다시 불러와 주세요.");
    if (before) seen.add(before);
  } while (before);
  return items;
}

export async function resolveSupportChat(client, { applicationId, inquiryChatId, projectId, participantId }) {
  if (applicationId && client.resolveApplicationChat) return client.resolveApplicationChat(applicationId);
  if (applicationId || inquiryChatId) {
    const seen = new Set();
    let before;
    do {
      const page = await client.listChats(before);
      const chat = page.items.find((item) => applicationId
        ? item.applicationId === applicationId
        : item.inquiryChatId === inquiryChatId);
      if (chat) return chat;
      before = page.nextCursor;
      if (before && seen.has(before)) throw new Error("대화 목록을 다시 불러와 주세요.");
      if (before) seen.add(before);
    } while (before);
    return null;
  }
  if (!projectId || !participantId) return null;
  return client.openInquiryChat(projectId, participantId);
}

export function openSupportChat(target) {
  window.dispatchEvent(new CustomEvent(OPEN_SUPPORT_CHAT, { detail: target }));
}
