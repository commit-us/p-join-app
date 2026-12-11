import { randomUUID } from "node:crypto";
import { ApiError } from "../errors.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { parsePasswordChange } from "../auth/validation.js";
import { featuredProfileCards, featuredProfileGitHubUrl, featuredProfileSelect } from "../github/repositories.js";
import { processImage } from "../images/process.js";

const PROFILE_SELECT = {
  id: true,
  loginId: true,
  techStackIds: true,
  email: true,
  nickname: true,
  bio: true,
  portfolioUrl: true,
  profileImageKey: true,
  externalAccounts: featuredProfileSelect,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROFILE_TECH_STACK_LIMIT = 10;
const AVATAR_UPDATE_ATTEMPTS = 3;

function isUniqueConflict(error) {
  return error?.code === "P2002" || error?.code === "23505";
}

export function profileResult(user, storage) {
  return {
    id: user.id,
    loginId: user.loginId,
    email: user.email,
    techStacks: user.techStacks ?? [],
    nickname: user.nickname,
    bio: user.bio,
    avatarUrl: user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
    websiteUrl: user.portfolioUrl,
    githubUrl: featuredProfileGitHubUrl(user),
    featuredRepositories: featuredProfileCards(user),
  };
}

async function findProfileTechStacks(prisma, ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const stacks = await prisma.techStack.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, logoUrl: true },
  });
  const byId = new Map(stacks.map(({ id, name, logoUrl }) => [
    id, { techStackId: id, name, officialLogoUrl: logoUrl },
  ]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

function invalidTechStacks(message) {
  return ApiError.fromCode("INVALID_TECH_STACK", message, { field: "techStackIds" });
}

export async function getProfile(prisma, userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
  if (!user) throw ApiError.fromCode("UNAUTHENTICATED");
  return { ...user, techStacks: await findProfileTechStacks(prisma, user.techStackIds) };
}

export async function getPublicProfile(prisma, userId) {
  if (typeof userId !== "string" || !UUID.test(userId)) {
    throw ApiError.fromCode("USER_NOT_FOUND");
  }
  const user = await prisma.user.findFirst({
    where: { id: userId, status: "ACTIVE" },
    select: {
      id: true,
      nickname: true,
      bio: true,
      portfolioUrl: true,
      profileImageKey: true,
      externalAccounts: featuredProfileSelect,
    },
  });
  if (!user) throw ApiError.fromCode("USER_NOT_FOUND");
  return user;
}

export function publicProfileResult(user, storage) {
  return {
    id: user.id,
    nickname: user.nickname,
    bio: user.bio,
    avatarUrl: user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
    websiteUrl: user.portfolioUrl,
    githubUrl: featuredProfileGitHubUrl(user),
    featuredRepositories: featuredProfileCards(user),
  };
}

function optionalText(value, max, { url = false, field } = {}) {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw ApiError.fromCode("INVALID_INPUT", "프로필 입력값을 확인해 주세요.", { field });
  }
  const text = value.trim();
  if (!text) return null;
  if ([...text].length > max) {
    throw ApiError.fromCode("INVALID_INPUT", "프로필 입력값을 확인해 주세요.", { field });
  }
  if (url) {
    const parsed = URL.parse(text);
    if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw ApiError.fromCode("INVALID_INPUT", "웹사이트 주소를 확인해 주세요.", { field });
    }
  }
  return text;
}

function parseProfileChanges(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length) {
    throw ApiError.fromCode("INVALID_INPUT", "프로필 입력값을 확인해 주세요.");
  }
  const data = {};
  for (const [field, value] of Object.entries(input)) {
    if (field === "nickname") {
      const nickname = typeof value === "string" ? value.trim() : "";
      if ([...nickname].length < 2 || [...nickname].length > 20) {
        throw ApiError.fromCode("INVALID_INPUT", "닉네임을 확인해 주세요.", { field: "nickname" });
      }
      data.nickname = nickname;
    } else if (field === "techStackIds") {
      if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !UUID.test(id))) {
        throw invalidTechStacks();
      }
      if (value.length > PROFILE_TECH_STACK_LIMIT) {
        throw invalidTechStacks("기술 스택은 최대 10개까지 선택할 수 있습니다.");
      }
      const ids = value.map((id) => id.toLowerCase());
      if (new Set(ids).size !== ids.length) throw invalidTechStacks();
      data.techStackIds = ids;
    } else if (field === "bio") {
      data.bio = optionalText(value, 500, { field: "bio" });
    } else if (field === "websiteUrl") {
      data.portfolioUrl = optionalText(value, 2_048, { url: true, field: "websiteUrl" });
    } else {
      throw ApiError.fromCode("INVALID_INPUT", "수정할 수 없는 프로필 항목입니다.", { field });
    }
  }
  return data;
}

export async function updateProfile(prisma, userId, input) {
  try {
    const data = parseProfileChanges(input);
    if (data.techStackIds === undefined) {
      const user = await prisma.user.update({ where: { id: userId }, data, select: PROFILE_SELECT });
      return { ...user, techStacks: await findProfileTechStacks(prisma, user.techStackIds) };
    }
    return await prisma.$transaction(async (db) => {
      const techStacks = await findProfileTechStacks(db, data.techStackIds);
      if (techStacks.length !== data.techStackIds.length) throw invalidTechStacks();
      const user = await db.user.update({ where: { id: userId }, data, select: PROFILE_SELECT });
      return { ...user, techStacks };
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (isUniqueConflict(error)) {
      throw ApiError.fromCode("DUPLICATE_NICKNAME", undefined, {
        field: "nickname",
      });
    }
    throw error;
  }
}

export async function changePassword(prisma, userId, input) {
  const { currentPassword, newPassword } = parsePasswordChange(input);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true, authVersion: true },
  });
  if (!user?.passwordHash || !await verifyPassword(user.passwordHash, currentPassword)) {
    throw ApiError.fromCode("INVALID_CURRENT_PASSWORD", undefined, {
      field: "currentPassword",
    });
  }
  if (await verifyPassword(user.passwordHash, newPassword)) {
    throw ApiError.fromCode("SAME_PASSWORD", undefined, {
      field: "newPassword",
    });
  }
  const passwordHash = await hashPassword(newPassword);
  try {
    await prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: userId, passwordHash: user.passwordHash, authVersion: user.authVersion },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      if (result.count !== 1) {
        throw ApiError.fromCode("PASSWORD_CHANGED");
      }
      await tx.session.deleteMany({ where: { userId } });
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw ApiError.fromCode("SERVICE_UNAVAILABLE", "비밀번호를 변경할 수 없습니다.", { cause: error });
  }
}

async function deleteAvatarObject(storage, key) {
  try {
    await storage.delete(key);
  } catch (error) {
    console.error("Failed to delete avatar object", { key, error });
  }
}

export async function replaceAvatar(prisma, storage, userId, input) {
  const image = await processImage(input);
  const key = `users/${userId}/avatars/${randomUUID()}.webp`;
  try {
    await storage.put(key, image.body, image.contentType);
  } catch (error) {
    throw ApiError.fromCode("STORAGE_UNAVAILABLE", "이미지를 저장할 수 없습니다.", { cause: error });
  }

  const findAvatar = {
    where: { id: userId, status: "ACTIVE" },
    select: { profileImageKey: true },
  };
  let previousKey;
  let writePrepared = false;
  try {
    await prisma.$transaction(async (tx) => {
      for (let attempt = 0; attempt < AVATAR_UPDATE_ATTEMPTS; attempt += 1) {
        const current = await tx.user.findUnique(findAvatar);
        if (!current) throw ApiError.fromCode("UNAUTHENTICATED");

        const updated = await tx.user.updateMany({
          where: { ...findAvatar.where, profileImageKey: current.profileImageKey },
          data: { profileImageKey: key },
        });
        if (updated.count === 1) {
          previousKey = current.profileImageKey;
          writePrepared = true;
          return;
        }
      }
      throw ApiError.fromCode("SERVICE_UNAVAILABLE", "프로필 이미지 교체를 다시 시도해 주세요.");
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    if (!writePrepared || error?.code === "P2034") {
      await deleteAvatarObject(storage, key);
      throw error;
    }

    // The commit may have succeeded even if the connection failed while acknowledging it.
    let committed = false;
    try {
      const current = await prisma.user.findUnique(findAvatar);
      committed = current?.profileImageKey === key;
    } catch (readError) {
      console.error("Failed to confirm avatar replacement", { key, error: readError });
    }
    if (!committed) {
      console.error("Avatar replacement outcome unknown; retaining uploaded object", { key, previousKey });
      throw error;
    }
  }

  if (previousKey) await deleteAvatarObject(storage, previousKey);
  return { avatarUrl: storage.publicUrl(key) };
}
