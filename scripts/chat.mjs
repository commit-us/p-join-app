import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const compose = ["compose", "-f", "docker-compose.yml", "-f", "docker-compose.chat.yml"];
const base = process.env.KAFKA_CONNECT_URL ?? "http://localhost:8083";
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: "inherit", env: process.env });
    child.once("error", reject);
    child.once("exit", (code, signal) => code === 0 ? resolve() : reject(new Error(`${command} failed (${signal ?? code})`)));
  });
}
function npm(args) {
  if (!process.env.npm_execpath) throw new Error("Run this script through npm run chat:setup or npm run dev:chat.");
  return run(process.execPath, [process.env.npm_execpath, ...args]);
}
async function status() {
  const response = await fetch(`${base}/connectors/pjoin-chat-outbox/status`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`Connector status: HTTP ${response.status}`);
  return response.json();
}
async function waitFor(check, label) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try { if (await check()) return; } catch { /* Connect may still be starting. */ }
    await delay(3000);
  }
  throw new Error(`${label} did not become ready. Run npm run chat:status and inspect Docker logs.`);
}
async function setup() {
  const database = process.env.DATABASE_URL && URL.parse(process.env.DATABASE_URL);
  if (!database || !["postgres:", "postgresql:"].includes(database.protocol) ||
      !["localhost", "127.0.0.1"].includes(database.hostname) || (database.port || "5432") !== "5432" ||
      database.pathname !== "/pjoin" || database.searchParams.has("host") || database.searchParams.has("hostaddr") ||
      database.searchParams.has("port") || decodeURIComponent(database.username) !== "pjoin" ||
      decodeURIComponent(database.password) !== "pjoin_local_dev") {
    throw new Error("chat:setup uses the local Compose pjoin database. DATABASE_URL must match docker-compose.yml; no migration was applied.");
  }
  await import("kafkajs");
  await run("docker", [...compose, "up", "-d", "--wait"]);
  await npm(["exec", "--workspace=@pjoin/api", "--", "prisma", "migrate", "deploy"]);
  await npm(["run", "db:generate"]);
  console.log("Waiting for Kafka Connect...");
  await waitFor(async () => (await fetch(`${base}/connectors`, { signal: AbortSignal.timeout(3000) })).ok, "Kafka Connect");
  await run(process.execPath, ["scripts/register-chat-connector.mjs"]);
  await waitFor(async () => {
    const result = await status();
    return result.connector?.state === "RUNNING" && result.tasks?.length > 0 && result.tasks.every((task) => task.state === "RUNNING");
  }, "Debezium connector");
  console.log("Chat infrastructure ready: PostgreSQL, Kafka, Debezium connector RUNNING.");
}

try {
  const action = process.argv[2];
  if (action === "status") {
    await run("docker", [...compose, "ps"]);
    console.log(JSON.stringify(await status(), null, 2));
  } else if (action === "stop") {
    await run("docker", [...compose, "stop", "connect", "kafka"]);
  } else if (action === "setup" || action === "dev") {
    await setup();
    if (action === "dev") {
      process.env.CHAT_EVENT_TRANSPORT = "kafka";
      process.env.KAFKA_BROKERS ||= "localhost:9092";
      process.env.CHAT_SSE_INSTANCE_ID ||= "local-api-1";
      await import("./dev.mjs");
    }
  } else throw new Error("Expected setup, dev, status or stop.");
} catch (error) {
  console.error(`Chat startup failed: ${error.code === "ERR_MODULE_NOT_FOUND" ? "Run npm ci to install KafkaJS first." : error.message}`);
  process.exitCode = 1;
}
