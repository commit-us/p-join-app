// Each page is ordered oldest first. Walk backwards until the last fully
// synchronized message is found, rather than trusting a locally sent message
// as the boundary of a complete server history.
export async function fetchMessageUpdates(client, chat, { anchorId, isCancelled = () => false } = {}) {
  if (isCancelled()) return null;
  let page = await client.listMessages(chat);
  const closedAt = page.closedAt, closedById = page.closedById;
  if (isCancelled()) return null;
  const newestId = page.items.at(-1)?.id ?? anchorId ?? null;
  const items = [...page.items];
  const seen = new Set();
  while (page.nextCursor && (!anchorId || !page.items.some((message) => message.id === anchorId))) {
    const before = page.nextCursor;
    if (seen.has(before)) throw new Error("메시지 페이지를 이어 불러오지 못했습니다. 다시 시도해 주세요.");
    seen.add(before);
    page = await client.listMessages(chat, before);
    if (isCancelled()) return null;
    items.unshift(...page.items);
  }
  return { items, newestId, exhausted: !page.nextCursor, closedAt, closedById };
}
