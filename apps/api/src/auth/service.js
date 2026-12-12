import { createHash } from "node:crypto";
import { ApiError } from "../errors.js";
import { hashPassword, passwordNeedsRehash, verifyPassword } from "./password.js";
import { createSession, destroySession, storeSession } from "./session.js";
import { parseCredentials } from "./validation.js";

const DUMMY_PASSWORD_HASH = hashPassword("not-a-real-user-password");
const SIGNUP_UNIQUE_FIELDS = new Map([
  ["users_login_id_key", "loginId"],
  ["users_email_key", "email"],
  ["users_nickname_key", "nickname"],
  ["login_id", "loginId"],
  ["loginId", "loginId"],
  ["email", "email"],
  ["nickname", "nickname"],
]);

function isUniqueConflict(error) {
  return error?.code === "P2002" || error?.code === "23505";
}

function duplicateField(error) {
  const constraint = error.meta?.driverAdapterError?.cause?.constraint;
  const target = constraint?.index ?? constraint?.fields ?? error.meta?.target ??
    error.meta?.constraint ?? error.constraint;
  if (Array.isArray(target)) {
    return target.length === 1 ? SIGNUP_UNIQUE_FIELDS.get(target[0]) : undefined;
  }
  return SIGNUP_UNIQUE_FIELDS.get(target);
}

export async function signup(prisma, input, previousSessionId) {
  const values = parseCredentials(input, { signup: true });
  const passwordHash = await hashPassword(values.password);
  let user;
  try {
    user = await prisma.user.create({
      data: {
        loginId: values.loginId,
        email: values.email,
        nickname: values.nickname,
        passwordHash,
      },
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const field = duplicateField(error);
      const label = { loginId: "ID", email: "이메일", nickname: "닉네임" }[field];
      throw ApiError.fromCode("DUPLICATE_ACCOUNT",
        label ? `이미 사용 중인 ${label}입니다.` : undefined,
        { field });
    }
    throw error;
  }
  let session;
  try {
    session = await createSession(prisma, user, new Date(), previousSessionId);
  } catch (error) {
    if (["SERVICE_UNAVAILABLE", "UNAUTHENTICATED"].includes(error?.code)) {
      throw ApiError.fromCode("SIGNUP_SESSION_FAILED", undefined, { cause: error });
    }
    throw error;
  }
  return { user, session };
}

export async function login(prisma, input, previousSessionId) {
  const { identifier, identifierField, password } = parseCredentials(input);
  const user = await prisma.user.findUnique({
    where: { [identifierField]: identifier },
  });
  const hash = user?.passwordHash ?? await DUMMY_PASSWORD_HASH;
  const valid = await verifyPassword(hash, password);
  if (!user || user.status !== "ACTIVE" || !user.passwordHash || !valid) {
    throw ApiError.fromCode("INVALID_CREDENTIALS");
  }

  if (passwordNeedsRehash(user.passwordHash)) {
    try {
      const nextHash = await hashPassword(password);
      await prisma.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash: nextHash },
      });
    } catch (error) {
      console.error("Failed to rehash password", { userId: user.id, error });
    }
  }
  const session = await createSession(prisma, user, new Date(), previousSessionId);
  const current = await prisma.user.findUnique({
    where: { id: user.id },
    select: { status: true, authVersion: true },
  });
  if (current?.status !== "ACTIVE" || current.authVersion !== session.authVersion) {
    await destroySession(prisma, session.id);
    throw ApiError.fromCode("INVALID_CREDENTIALS");
  }
  return { user, session };
}

function googleNickname(name, providerUserId) {
  const cleaned = typeof name === "string"
    ? Array.from(name).filter((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint >= 32 && codePoint !== 127;
    }).join("").trim().replace(/\s+/g, " ")
    : "";
  const base = Array.from(cleaned.length >= 2 ? cleaned : "Google 사용자").slice(0, 7).join("");
  const suffix = createHash("sha256").update(providerUserId).digest("hex").slice(0, 12);
  return `${base}_${suffix}`;
}

async function findGoogleAccount(prisma, providerUserId) {
  return prisma.userExternalAccount.findUnique({
    where: { provider_providerUserId: { provider: "GOOGLE", providerUserId } },
    include: { user: true },
  });
}

export async function googleLogin(prisma, identity, previousSessionId) {
  async function signIn(account) {
    if (account.status !== "CONNECTED") throw ApiError.fromCode("GOOGLE_ACCOUNT_UNAVAILABLE");
    if (account.user.status !== "ACTIVE") throw ApiError.fromCode("GOOGLE_ACCOUNT_WITHDRAWN");
    return { user: account.user, session: await createSession(prisma, account.user, new Date(), previousSessionId) };
  }

  const account = await findGoogleAccount(prisma, identity.providerUserId);
  if (account) return signIn(account);
  if (await prisma.user.findUnique({ where: { email: identity.email } })) {
    const linked = await findGoogleAccount(prisma, identity.providerUserId);
    if (linked) return signIn(linked);
    throw ApiError.fromCode("GOOGLE_ACCOUNT_CONFLICT");
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const nicknameSeed = attempt === 0 ? identity.providerUserId : `${identity.providerUserId}:${attempt}`;
    try {
      return await prisma.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            email: identity.email,
            nickname: googleNickname(identity.name, nicknameSeed),
            externalAccounts: {
              create: { provider: "GOOGLE", providerUserId: identity.providerUserId },
            },
          },
        });
        try {
          const session = await storeSession(transaction, user, new Date(), previousSessionId);
          return { user, session };
        } catch (error) {
          if (error instanceof ApiError) throw error;
          throw ApiError.fromCode("SERVICE_UNAVAILABLE", "세션을 저장할 수 없습니다.", { cause: error });
        }
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const emailOwner = await prisma.user.findUnique({ where: { email: identity.email } });
      const linked = await findGoogleAccount(prisma, identity.providerUserId);
      if (linked) return signIn(linked);
      if (emailOwner) {
        throw ApiError.fromCode("GOOGLE_ACCOUNT_CONFLICT");
      }
    }
  }
  throw ApiError.fromCode("DUPLICATE_NICKNAME");
}

export function authenticationResult(user, storage) {
  return {
    id: user.id,
    loginId: user.loginId,
    nickname: user.nickname,
    avatarUrl: user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
  };
}

export async function logout(prisma, sessionId) {
  await destroySession(prisma, sessionId);
}
