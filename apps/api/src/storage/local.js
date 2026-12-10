import { randomUUID } from "node:crypto";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { Router } from "express";

export const AVATAR_FILES_PATH = "/uploads";

const UUID = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const AVATAR_KEY = new RegExp(`^users/${UUID}/avatars/${UUID}\\.webp$`, "i");

export function localAvatarConfiguration(env, apiDirectory, port) {
  const directory = env.AVATAR_UPLOAD_DIR || ".uploads";
  const publicBaseUrl = env.AVATAR_PUBLIC_BASE_URL || `http://localhost:${port}${AVATAR_FILES_PATH}`;
  if (env.NODE_ENV === "production") {
    const url = URL.parse(publicBaseUrl);
    if (!isAbsolute(directory) || !url || !["http:", "https:"].includes(url.protocol) ||
        ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash) {
      throw new Error("Production avatar storage requires an absolute AVATAR_UPLOAD_DIR and a public AVATAR_PUBLIC_BASE_URL");
    }
  }
  return { directory: resolve(apiDirectory, directory), publicBaseUrl };
}

export class LocalAvatarStorage {
  constructor({ directory, publicBaseUrl }) {
    this.directory = resolve(directory);
    this.publicBaseUrl = publicBaseUrl.replace(/\/$/, "");
  }

  pathFor(key) {
    if (!AVATAR_KEY.test(key)) throw new Error("Invalid avatar key");
    return join(this.directory, key);
  }

  async put(key, body) {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o750 });
    const temporaryPath = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, body, { flag: "wx", mode: 0o640 });
      await rename(temporaryPath, path);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
  }

  async delete(key) {
    try {
      await unlink(this.pathFor(key));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  publicUrl(key) {
    return `${this.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
}

export function createAvatarFilesRouter(storage, prisma) {
  const router = Router();
  router.get(`${AVATAR_FILES_PATH}/users/:userId/avatars/:filename`, async (request, response, next) => {
    const { userId, filename } = request.params;
    const key = `users/${userId}/avatars/${filename}`;
    if (!AVATAR_KEY.test(key)) return response.sendStatus(404);

    response.set("Cache-Control", "no-store");
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: { status: true, profileImageKey: true },
    });
    if (owner?.status !== "ACTIVE" || owner.profileImageKey !== key) {
      return response.sendStatus(404);
    }

    response.sendFile(key, {
      root: storage.directory,
      headers: { "X-Content-Type-Options": "nosniff" },
    }, (error) => {
      if (!error) return;
      if (error.status === 404 && !response.headersSent) return response.sendStatus(404);
      next(error);
    });
  });
  return router;
}
