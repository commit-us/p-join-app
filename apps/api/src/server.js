import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { prisma } from "./db/client.js";
import { AVATAR_FILES_PATH, createAvatarFilesRouter, LocalAvatarStorage } from "./storage/local.js";

const port = Number(process.env.API_PORT ?? 4000);
const apiDirectory = fileURLToPath(new URL("../", import.meta.url));
const storage = new LocalAvatarStorage({
  directory: resolve(apiDirectory, process.env.AVATAR_UPLOAD_DIR || ".uploads"),
  publicBaseUrl: process.env.AVATAR_PUBLIC_BASE_URL || `http://localhost:${port}${AVATAR_FILES_PATH}`,
});
const app = createApp({ prisma, storage, publicUploads: createAvatarFilesRouter(storage) });

app.listen(port, () => {
  console.log(`P Join API listening on http://localhost:${port}`);
});
