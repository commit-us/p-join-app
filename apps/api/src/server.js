import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createGitHubClient } from "./github/client.js";
import { startFeaturedRepositorySync } from "./github/repositories.js";
import { prisma } from "./db/client.js";
import { createAvatarFilesRouter, localAvatarConfiguration, LocalAvatarStorage } from "./storage/local.js";

const port = Number(process.env.API_PORT ?? 4000);
const apiDirectory = fileURLToPath(new URL("../", import.meta.url));
const storage = new LocalAvatarStorage(localAvatarConfiguration(process.env, apiDirectory, port));
const github = createGitHubClient();
const app = createApp({ prisma, storage, github, publicUploads: createAvatarFilesRouter(storage) });

app.listen(port, () => {
  startFeaturedRepositorySync(prisma, github);
  console.log(`P Join API listening on http://localhost:${port}`);
});
