import test from "node:test";
import assert from "node:assert/strict";
import { createPreviewClient } from "./client.js";

test("preview failure retry, support isolation, read count and readonly behavior", async () => {
  const client = createPreviewClient();
  const { items: chats } = await client.listChats();
  const app = chats[0].applicationId;
  const payload = { clientMessageId: "30000000-0000-4000-8000-000000000001", body: "preview" };
  client.failNextSend();
  await assert.rejects(client.send(app, payload));
  const sent = await client.send(app, payload);
  assert.deepEqual(await client.send(app, payload), sent);
  assert.equal((await client.listMessages(app)).items.length, 2);
  assert.equal((await client.listMessages(chats[1].applicationId)).items.length, 1);
  await assert.rejects(client.send(chats[1].applicationId, payload), { code: "CHAT_READ_ONLY" });
  await client.read(app);
  assert.equal((await client.unread()).unreadCount, 1);
  assert.equal((await createPreviewClient().unread()).unreadCount, 2);
});
