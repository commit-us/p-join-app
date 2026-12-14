import { fileURLToPath } from "node:url";
import { setTimeout } from "node:timers/promises";
import { purgeWithdrawnAccounts } from "./auth/withdrawal.js";
import { createApp } from "./app.js";
import { startChatKafka } from "./modules/chat/kafka.js";
import { createGitHubClient } from "./github/client.js";
import { startFeaturedRepositorySync } from "./github/repositories.js";
import { prisma } from "./db/client.js";
import { startNotificationCleanup } from "./modules/notifications/cleanup.js";
import { createAvatarFilesRouter, localAvatarConfiguration, LocalAvatarStorage } from "./storage/local.js";

const port = Number(process.env.API_PORT ?? 4000);
const apiDirectory = fileURLToPath(new URL("../", import.meta.url));
const storage = new LocalAvatarStorage(localAvatarConfiguration(process.env, apiDirectory, port));
const github = createGitHubClient();
const app = createApp({ prisma, storage, github, publicUploads: createAvatarFilesRouter(storage, prisma) });
if (process.env.CHAT_EVENT_TRANSPORT === "kafka") {
  await startChatKafka({ prisma, eventBus: app.locals.chatEventBus });
}

app.listen(port, () => {
  startFeaturedRepositorySync(prisma, github);
  startNotificationCleanup(prisma);
  console.log(`P Join API listening on http://localhost:${port}`);
});

async function runAccountPurge() {
  for (;;) {
    try {
      await purgeWithdrawnAccounts(prisma, storage);
    } catch (error) {
      console.error("Account data purge failed", { code: error.code ?? error.name });
    }
    await setTimeout(60 * 60 * 1000, undefined, { ref: false });
  }
}

void runAccountPurge();
