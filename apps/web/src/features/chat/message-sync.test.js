import { expect, test, vi } from "vitest";
import { fetchMessageUpdates } from "./message-sync.js";

function server(count = 60) {
  const rows = Array.from({ length: count }, (_, index) => ({ id: `m${index}`, body: `message ${index}` }));
  const client = { listMessages: vi.fn(async (_chat, before) => {
    const end = before ? rows.findIndex((message) => message.id === before) : rows.length;
    const start = Math.max(0, end - 30);
    return { items: rows.slice(start, end), nextCursor: start > 0 ? rows[start].id : null };
  }) };
  return { rows, client };
}

test.each([40, 121])("fills a burst of %i messages until the last fully synchronized message", async (incoming) => {
  const { rows, client } = server(60 + incoming);
  const result = await fetchMessageUpdates(client, { applicationId: "application" }, { anchorId: "m59" });
  const received = new Set(result.items.map((message) => message.id));
  for (let index = 60; index < rows.length; index++) expect(received.has(`m${index}`)).toBe(true);
  expect(result.newestId).toBe(rows.at(-1).id);
  expect(result.exhausted).toBe(false);
  expect(client.listMessages).toHaveBeenCalledTimes(Math.ceil((incoming + 1) / 30));
});

test("an initially empty conversation loads all arrivals, and an overlapping page stops immediately", async () => {
  const { client } = server(40);
  const result = await fetchMessageUpdates(client, { kind: "inquiry", inquiryChatId: "inquiry" }, { anchorId: null });
  expect(result.items).toHaveLength(40);
  expect(result.exhausted).toBe(true);
  client.listMessages.mockClear();
  const update = await fetchMessageUpdates(client, "app", { anchorId: "m39" });
  expect(client.listMessages).toHaveBeenCalledTimes(1);
  expect(update.newestId).toBe("m39");
});

test("messages arriving during catch-up remain discoverable on the next poll", async () => {
  const { rows, client } = server(100);
  const original = client.listMessages.getMockImplementation();
  client.listMessages.mockImplementation(async (chat, before) => {
    if (before && rows.length === 100) rows.push({ id: "m100", body: "new during catch-up" });
    return original(chat, before);
  });
  const first = await fetchMessageUpdates(client, "app", { anchorId: "m59" });
  expect(first.newestId).toBe("m99");
  const second = await fetchMessageUpdates(client, "app", { anchorId: first.newestId });
  expect(second.items.some((message) => message.id === "m100")).toBe(true);
});

test("cancellation discards a stale response and a page failure does not become a successful checkpoint", async () => {
  let cancelled = false;
  const { client } = server(100);
  const original = client.listMessages.getMockImplementation();
  client.listMessages.mockImplementation(async (chat, before) => {
    if (before) cancelled = true;
    return original(chat, before);
  });
  expect(await fetchMessageUpdates(client, "app", { anchorId: "m59", isCancelled: () => cancelled })).toBeNull();
  let failOlderPage = true;
  client.listMessages.mockImplementation(async (chat, before) => {
    if (before && failOlderPage) { failOlderPage = false; throw new Error("page failed"); }
    return original(chat, before);
  });
  await expect(fetchMessageUpdates(client, "app", { anchorId: "m59" })).rejects.toThrow("page failed");
  const retry = await fetchMessageUpdates(client, "app", { anchorId: "m59" });
  expect(retry.items.some((message) => message.id === "m60")).toBe(true);
});

test("a repeated cursor fails explicitly rather than silently abandoning a missing interval", async () => {
  const client = { listMessages: vi.fn().mockResolvedValue({ items: [], nextCursor: "repeated" }) };
  await expect(fetchMessageUpdates(client, "app", { anchorId: "old" })).rejects.toThrow("메시지 페이지");
});
