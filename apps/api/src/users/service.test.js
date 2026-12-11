import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { hashPassword } from "../auth/password.js";
import { MemoryObjectStorage } from "../storage/memory.js";
import {
  changePassword,
  getProfile,
  getPublicProfile,
  publicProfileResult,
  replaceAvatar,
  updateProfile,
} from "./service.js";

test("profile update converts blank optional fields to database null", async () => {
  let update;
  const prisma = {
    user: {
      update: async (input) => {
        update = input;
        return { id: "user", ...input.data };
      },
    },
  };
  await updateProfile(prisma, "user", { bio: "  ", websiteUrl: "" });
  assert.deepEqual(update.data, { bio: null, portfolioUrl: null });
});

test("profile update rejects blank nickname and unsafe URLs", async () => {
  const prisma = { user: { update: async () => assert.fail("must not update") } };
  await assert.rejects(() => updateProfile(prisma, "user", { nickname: " " }),
    (error) => error.code === "INVALID_INPUT" && error.field === "nickname");
  await assert.rejects(() => updateProfile(prisma, "user", { websiteUrl: "javascript:alert(1)" }),
    (error) => error.code === "INVALID_INPUT" && error.field === "websiteUrl");
});

test("profile tech stacks retain selection order on reread and support clearing", async () => {
  const catalog = Array.from({ length: 11 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    name: `Stack ${index + 1}`,
    logoUrl: index === 0 ? "https://example.com/stack.svg" : null,
  }));
  const user = { id: "user", techStackIds: [] };
  const catalogLookups = [];
  const prisma = {
    $transaction: (run) => run(prisma),
    user: {
      update: async ({ data }) => Object.assign(user, data),
      findUnique: async () => user,
    },
    techStack: {
      findMany: async ({ where }) => {
        catalogLookups.push(where.id.in);
        return catalog.filter(({ id }) => where.id.in.includes(id));
      },
    },
  };
  const catalogIds = catalog.map(({ id }) => id);
  const ids = catalogIds.slice(0, 10).reverse();

  const saved = await updateProfile(prisma, user.id, { techStackIds: ids });
  assert.deepEqual(catalogLookups, [ids]);
  assert.deepEqual(saved.techStacks, catalog.slice(0, 10).reverse().map(({ id, name, logoUrl }) => ({
    techStackId: id, name, officialLogoUrl: logoUrl,
  })));
  await updateProfile(prisma, user.id, { bio: "소개" });
  assert.deepEqual((await getProfile(prisma, user.id)).techStacks.map(({ techStackId }) => techStackId), ids);

  for (const invalidIds of [[ids[0], ids[0]], catalogIds, ["00000000-0000-4000-8000-000000000099"]]) {
    await assert.rejects(updateProfile(prisma, user.id, { techStackIds: invalidIds }),
      { code: "INVALID_TECH_STACK", field: "techStackIds" });
  }
  assert.deepEqual(user.techStackIds, ids);

  const lookupCount = catalogLookups.length;
  const cleared = await updateProfile(prisma, user.id, { techStackIds: [] });
  assert.deepEqual(cleared.techStacks, []);
  assert.deepEqual((await getProfile(prisma, user.id)).techStacks, []);
  assert.equal(catalogLookups.length, lookupCount);
});

test("public profile queries active users and returns only whitelisted fields", async () => {
  let query;
  const userId = "00000000-0000-4000-8000-000000000001";
  const prisma = {
    user: {
      findFirst: async (input) => {
        query = input;
        return {
          id: userId,
          nickname: "테스터",
          bio: "소개",
          portfolioUrl: "https://example.com",
          profileImageKey: "users/user/avatar.webp",
          email: "must-not-leak@example.com",
          loginId: "must-not-leak",
          authVersion: 3,
        };
      },
    },
  };
  const user = await getPublicProfile(prisma, userId);
  const result = publicProfileResult(user, new MemoryObjectStorage());
  assert.deepEqual(query.where, { id: userId, status: "ACTIVE" });
  assert.deepEqual(Object.keys(query.select), [
    "id", "nickname", "bio", "portfolioUrl", "profileImageKey", "externalAccounts",
  ]);
  assert.deepEqual(result, {
    id: userId,
    nickname: "테스터",
    bio: "소개",
    avatarUrl: "https://storage.test/users/user/avatar.webp",
    websiteUrl: "https://example.com",
    githubUrl: null,
    featuredRepositories: [],
  });
});

test("public profile hides malformed, missing, and withdrawn users behind the same 404", async () => {
  const prisma = { user: { findFirst: async () => null } };
  for (const userId of ["not-a-uuid", "00000000-0000-4000-8000-000000000001"]) {
    await assert.rejects(
      () => getPublicProfile(prisma, userId),
      (error) => error.status === 404 && error.code === "USER_NOT_FOUND",
    );
  }
});

test("password change increments auth version and deletes every session", async () => {
  const currentHash = await hashPassword("current-password");
  let updated;
  let deleted;
  const tx = {
    user: { updateMany: async (input) => { updated = input; return { count: 1 }; } },
    session: { deleteMany: async (input) => { deleted = input; } },
  };
  const prisma = {
    user: { findUnique: async () => ({ passwordHash: currentHash, authVersion: 2 }) },
    $transaction: async (operation) => operation(tx),
  };
  await changePassword(prisma, "user-id", {
    currentPassword: "current-password",
    newPassword: "different-password",
  });
  assert.deepEqual(updated.data.authVersion, { increment: 1 });
  assert.deepEqual(deleted, { where: { userId: "user-id" } });
});

test("avatar replacement stores WebP key and removes the previous object", async () => {
  const storage = new MemoryObjectStorage();
  storage.objects.set("users/user-id/avatars/old.webp", { body: Buffer.from("old") });
  let savedKey;
  const prisma = {
    user: {
      findUnique: async () => ({ profileImageKey: "users/user-id/avatars/old.webp" }),
      updateMany: async ({ data }) => { savedKey = data.profileImageKey; return { count: 1 }; },
    },
    $transaction: (operation) => operation(prisma),
  };
  const png = await sharp({
    create: { width: 2, height: 2, channels: 4, background: "#ffffff" },
  }).png().toBuffer();
  const result = await replaceAvatar(prisma, storage, "user-id", png);
  assert.match(savedKey, /^users\/user-id\/avatars\/[0-9a-f-]+\.webp$/);
  assert.equal(storage.objects.has(savedKey), true);
  assert.equal(storage.objects.has("users/user-id/avatars/old.webp"), false);
  assert.equal(result.avatarUrl, `https://storage.test/${savedKey}`);
});

test("avatar replacement removes the new object when the database update fails", async () => {
  const storage = new MemoryObjectStorage();
  const prisma = {
    user: {
      findUnique: async () => ({ profileImageKey: null }),
      updateMany: async () => { throw new Error("database unavailable"); },
    },
    $transaction: (operation) => operation(prisma),
  };
  const png = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "#000000" },
  }).png().toBuffer();
  await assert.rejects(() => replaceAvatar(prisma, storage, "user-id", png));
  assert.equal(storage.objects.size, 0);
});

test("simultaneous avatar replacements remove both superseded objects", async () => {
  const storage = new MemoryObjectStorage();
  let key = "users/user-id/avatars/old.webp";
  await storage.put(key, Buffer.from("old"), "image/webp");
  const { promise: bothRead, resolve } = Promise.withResolvers();
  let reads = 0;
  const prisma = {
    user: {
      async findUnique() {
        const currentKey = key;
        reads += 1;
        if (reads === 2) resolve();
        await bothRead;
        return { profileImageKey: currentKey };
      },
      async updateMany({ where, data }) {
        if (where.profileImageKey !== key) return { count: 0 };
        key = data.profileImageKey;
        return { count: 1 };
      },
    },
    $transaction: (operation) => operation(prisma),
  };
  const png = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "#000000" },
  }).png().toBuffer();
  await Promise.all([
    replaceAvatar(prisma, storage, "user-id", png),
    replaceAvatar(prisma, storage, "user-id", png),
  ]);
  assert.equal(reads, 3);
  assert.deepEqual([...storage.objects.keys()], [key]);
});

test("avatar replacement preserves an uploaded object when commit outcome is unknown", async (context) => {
  context.mock.method(console, "error", () => {});
  const storage = new MemoryObjectStorage();
  const lostConnection = new Error("connection lost during commit");
  const prisma = {
    user: { findUnique: async () => { throw lostConnection; } },
    async $transaction(operation) {
      await operation({
        user: {
          findUnique: async () => ({ profileImageKey: null }),
          updateMany: async () => ({ count: 1 }),
        },
      });
      throw lostConnection;
    },
  };
  const png = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "#000000" },
  }).png().toBuffer();
  await assert.rejects(() => replaceAvatar(prisma, storage, "user-id", png), lostConnection);
  assert.equal(storage.objects.size, 1);
});
