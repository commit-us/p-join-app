import { readFile } from "node:fs/promises";
const config = JSON.parse(await readFile(new URL("../infra/chat/connector.json", import.meta.url), "utf8"));
const base = process.env.KAFKA_CONNECT_URL ?? "http://localhost:8083";
const response = await fetch(`${base}/connectors/pjoin-chat-outbox/config`, {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config),
});
if (!response.ok) throw new Error(`Connector registration failed: ${response.status} ${await response.text()}`);
console.log("Registered pjoin-chat-outbox; verify /connectors/pjoin-chat-outbox/status before demo.");
