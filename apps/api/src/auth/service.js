import { ApiError } from "../errors.js";
import { hashPassword, passwordNeedsRehash, verifyPassword } from "./password.js";
import { createSession, destroySession } from "./session.js";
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
  return { user, session };
}

export function authenticationResult(user) {
  return { id: user.id, loginId: user.loginId, nickname: user.nickname };
}

export async function logout(prisma, sessionId) {
  await destroySession(prisma, sessionId);
}
