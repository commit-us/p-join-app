import { createHash, randomBytes } from "node:crypto";
import { safeFrontendOrigin } from "../auth/Google.js";
import { loadSession } from "../auth/session.js";
import { ApiError } from "../errors.js";

const CALLBACK_PATH = "/api/users/me/github/callback";

function configuration() {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  const redirect = URL.parse(process.env.GITHUB_REDIRECT_URI || "");
  if (!clientId || !clientSecret || !redirect || redirect.pathname !== CALLBACK_PATH ||
      redirect.search || redirect.hash || redirect.username || redirect.password ||
      !["http:", "https:"].includes(redirect.protocol) ||
      (process.env.NODE_ENV === "production" && redirect.protocol !== "https:") ||
      safeFrontendOrigin(redirect.origin) !== redirect.origin) {
    throw ApiError.fromCode("SERVICE_UNAVAILABLE", "GitHub 계정 연결이 설정되지 않았습니다.");
  }
  return { clientId, clientSecret, redirectUri: redirect.href };
}

export function githubAccountRedirect(result) {
  const redirect = URL.parse(process.env.GITHUB_REDIRECT_URI || "");
  const url = new URL("/account", safeFrontendOrigin(redirect?.origin));
  url.searchParams.set("github", result);
  return url.href;
}

export async function lockGitHubSettings(tx, auth) {
  await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${auth.userId}::uuid FOR UPDATE`;
  if (!await loadSession(tx, auth.sessionId)) throw ApiError.fromCode("UNAUTHENTICATED");
}

export async function beginGitHubAuthorization(prisma, auth, origin) {
  const { clientId, redirectUri } = configuration();
  if (origin !== new URL(redirectUri).origin) {
    throw ApiError.fromCode("INVALID_ORIGIN", "GitHub 연결은 설정된 웹 주소에서 시작해 주세요.");
  }
  const state = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const data = { state, codeVerifier, expiresAt: new Date(Date.now() + 10 * 60_000), used: false };

  await prisma.$transaction(async (tx) => {
    await lockGitHubSettings(tx, auth);
    await tx.gitHubAuthorization.upsert({
      where: { sessionId: auth.sessionId },
      create: { sessionId: auth.sessionId, ...data },
      update: data,
    });
  });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "",
    state,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return { authorizationUrl: url.href };
}

export async function finishGitHubAuthorization(prisma, github, auth, query) {
  if (!auth || typeof query.state !== "string" || !/^[\w-]{43}$/.test(query.state)) {
    throw ApiError.fromCode("GITHUB_AUTH_INVALID");
  }
  const key = { sessionId: auth.sessionId, state: query.state };
  const attempt = await prisma.gitHubAuthorization.findUnique({ where: key });
  const claimed = await prisma.gitHubAuthorization.updateMany({
    where: { ...key, used: false, expiresAt: { gt: new Date() } },
    data: { used: true },
  });
  if (!attempt || claimed.count !== 1) throw ApiError.fromCode("GITHUB_AUTH_INVALID");
  try {
    if (query.error === "access_denied") return "cancelled";
    if (typeof query.code !== "string" || !query.code) throw ApiError.fromCode("GITHUB_AUTH_INVALID");
    const config = configuration();
    let identity;
    try {
      identity = await github.exchangeIdentity({ ...config, code: query.code, codeVerifier: attempt.codeVerifier });
    } catch (error) {
      error.githubStage ??= "token_exchange";
      throw error;
    }

    await prisma.$transaction(async (tx) => {
      await lockGitHubSettings(tx, auth);
      const consumed = await tx.gitHubAuthorization.deleteMany({
        where: { ...key, used: true, expiresAt: { gt: new Date() } },
      });
      if (consumed.count !== 1) throw ApiError.fromCode("GITHUB_AUTH_INVALID");
      const account = await tx.userExternalAccount.findUnique({
        where: { userId_provider: { userId: auth.userId, provider: "GITHUB" } },
      });
      if (account) {
        if (account.providerUserId !== identity.id) throw ApiError.fromCode("GITHUB_ACCOUNT_CONFLICT");
        await tx.userExternalAccount.update({
          where: { id: account.id },
          data: { providerLogin: identity.login, status: "CONNECTED", disconnectedAt: null },
        });
      } else {
        await tx.userExternalAccount.create({
          data: {
            userId: auth.userId, provider: "GITHUB", providerUserId: identity.id, providerLogin: identity.login,
          },
        });
      }
    });
    return "connected";
  } catch (error) {
    if (error?.code === "P2002") throw ApiError.fromCode("GITHUB_ACCOUNT_CONFLICT");
    throw error;
  } finally {
    await prisma.gitHubAuthorization.deleteMany({ where: key });
  }
}

export async function disconnectGitHub(prisma, auth) {
  await prisma.$transaction(async (tx) => {
    await lockGitHubSettings(tx, auth);
    await tx.gitHubAuthorization.deleteMany({ where: { session: { userId: auth.userId } } });
    await tx.userExternalAccount.deleteMany({ where: { userId: auth.userId, provider: "GITHUB" } });
  });
}
