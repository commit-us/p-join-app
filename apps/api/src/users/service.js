import { randomUUID } from "node:crypto";
import { AppError } from "../http/errors.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { parsePasswordChange } from "../auth/validation.js";
import { processImage } from "../images/process.js";

const PROFILE_SELECT = {
  id: true,
  loginId: true,
  email: true,
  nickname: true,
  bio: true,
  portfolioUrl: true,
  profileImageKey: true,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AVATAR_UPDATE_ATTEMPTS = 3;

function isUniqueConflict(error) {
  return error?.code === "P2002" || error?.code === "23505";
}

export function profileResult(user, storage) {
  return {
    id: user.id,
    loginId: user.loginId,
    email: user.email,
    nickname: user.nickname,
    bio: user.bio,
    avatarUrl: user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
    websiteUrl: user.portfolioUrl,
  };
}

export async function getProfile(prisma, userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
  if (!user) throw new AppError(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  return user;
}

export async function getPublicProfile(prisma, userId) {
  if (typeof userId !== "string" || !UUID.test(userId)) {
    throw new AppError(404, "USER_NOT_FOUND", "사용자를 찾을 수 없습니다.");
  }
  const user = await prisma.user.findFirst({
    where: { id: userId, status: "ACTIVE" },
    select: {
      id: true,
      nickname: true,
      bio: true,
      portfolioUrl: true,
      profileImageKey: true,
    },
  });
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "사용자를 찾을 수 없습니다.");
  return user;
}

export function publicProfileResult(user, storage) {
  return {
    id: user.id,
    nickname: user.nickname,
    bio: user.bio,
    avatarUrl: user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
    websiteUrl: user.portfolioUrl,
  };
}

function optionalText(value, max, { url = false, field } = {}) {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new AppError(400, "INVALID_INPUT", "프로필 입력값을 확인해 주세요.", { field });
  }
  const text = value.trim();
  if (!text) return null;
  if ([...text].length > max) {
    throw new AppError(400, "INVALID_INPUT", "프로필 입력값을 확인해 주세요.", { field });
  }
  if (url) {
    const parsed = URL.parse(text);
    if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new AppError(400, "INVALID_INPUT", "웹사이트 주소를 확인해 주세요.", { field });
    }
  }
  return text;
}

function parseProfileChanges(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length) {
    throw new AppError(400, "INVALID_INPUT", "프로필 입력값을 확인해 주세요.");
  }
  const data = {};
  for (const [field, value] of Object.entries(input)) {
    if (field === "nickname") {
      const nickname = typeof value === "string" ? value.trim() : "";
      if ([...nickname].length < 2 || [...nickname].length > 20) {
        throw new AppError(400, "INVALID_INPUT", "닉네임을 확인해 주세요.", { field: "nickname" });
      }
      data.nickname = nickname;
    } else if (field === "bio") {
      data.bio = optionalText(value, 500, { field: "bio" });
    } else if (field === "websiteUrl") {
      data.portfolioUrl = optionalText(value, 2_048, { url: true, field: "websiteUrl" });
    } else {
      throw new AppError(400, "INVALID_INPUT", "수정할 수 없는 프로필 항목입니다.", { field });
    }
  }
  return data;
}

export async function updateProfile(prisma, userId, input) {
  try {
    return await prisma.user.update({
      where: { id: userId },
      data: parseProfileChanges(input),
      select: PROFILE_SELECT,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isUniqueConflict(error)) {
      throw new AppError(409, "DUPLICATE_NICKNAME", "이미 사용 중인 닉네임입니다.", {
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
    throw new AppError(400, "INVALID_CURRENT_PASSWORD", "현재 비밀번호가 올바르지 않습니다.", {
      field: "currentPassword",
    });
  }
  if (await verifyPassword(user.passwordHash, newPassword)) {
    throw new AppError(400, "SAME_PASSWORD", "현재 비밀번호와 다른 비밀번호를 사용해 주세요.", {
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
        throw new AppError(409, "PASSWORD_CHANGED", "비밀번호가 이미 변경되었습니다. 다시 로그인해 주세요.");
      }
      await tx.session.deleteMany({ where: { userId } });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, "SERVICE_UNAVAILABLE", "비밀번호를 변경할 수 없습니다.", { cause: error });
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
    throw new AppError(503, "STORAGE_UNAVAILABLE", "이미지를 저장할 수 없습니다.", { cause: error });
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
        if (!current) throw new AppError(401, "UNAUTHENTICATED", "로그인이 필요합니다.");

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
      throw new AppError(503, "SERVICE_UNAVAILABLE", "프로필 이미지 교체를 다시 시도해 주세요.");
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
