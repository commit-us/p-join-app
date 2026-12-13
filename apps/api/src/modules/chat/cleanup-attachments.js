import { readdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { prisma } from "../../db/client.js";
import { createAttachmentStorage } from "./attachment-storage.js";

// Manual local maintenance only. Pending/sent database rows are never removed.
async function cleanup() {
  const target = new URL(process.env.DATABASE_URL);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(target.hostname) ||
    target.searchParams.has("host") || target.searchParams.has("hostaddr")) throw new Error("Only a local development DB is allowed");
  const root = resolve(process.env.CHAT_UPLOAD_DIR || fileURLToPath(new URL("../../../.uploads/chat-private/", import.meta.url)));
  const storage = createAttachmentStorage();
  const names = await readdir(root).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
  let candidates = 0;
  for (const key of names) {
    if (!/^[0-9a-f-]{36}$/i.test(key)) continue;
    const file = await stat(storage.pathFor(key));
    if (!file.isFile() || file.mtimeMs > Date.now() - 86400000) continue;
    if (await prisma.chatAttachment.findUnique({ where: { storageKey: key }, select: { id: true } })) continue;
    candidates++;
    if (process.argv.includes("--apply")) await storage.remove(key);
  }
  console.log(JSON.stringify({ mode: process.argv.includes("--apply") ? "apply" : "dry-run", orphanFiles: candidates }));
}

try { await cleanup(); }
catch (error) { console.error("Attachment cleanup failed", { code: error.code ?? error.name }); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
