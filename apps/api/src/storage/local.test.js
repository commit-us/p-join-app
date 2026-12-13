import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { localAvatarConfiguration } from "./local.js";

test("production avatar configuration requires durable storage path and public URL", () => {
  const env = { NODE_ENV: "production" };
  assert.throws(() => localAvatarConfiguration(env, "/app/api", 4000), /AVATAR_UPLOAD_DIR/);
  assert.throws(() => localAvatarConfiguration({
    ...env, AVATAR_UPLOAD_DIR: "/mnt/avatars",
  }, "/app/api", 4000), /AVATAR_PUBLIC_BASE_URL/);
  assert.deepEqual(localAvatarConfiguration({
    ...env, AVATAR_UPLOAD_DIR: "/mnt/avatars",
    AVATAR_PUBLIC_BASE_URL: "https://api.example.test/uploads",
  }, "/app/api", 4000), {
    directory: resolve("/mnt/avatars"),
    publicBaseUrl: "https://api.example.test/uploads",
  });
});
