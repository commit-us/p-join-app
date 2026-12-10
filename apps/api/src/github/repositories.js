import { ApiError } from "../errors.js";
import { githubId } from "./client.js";
import { lockGitHubSettings } from "./oauth.js";

const HOUR = 60 * 60_000;
const CHECK_INTERVAL = 6 * HOUR;
const DISPLAY_LIMIT = 24 * HOUR;
const MAX_FEATURED = 3;
const SORT_SELECTION = { position: "asc" };

async function connectedAccount(prisma, userId) {
  return prisma.userExternalAccount.findUnique({
    where: { userId_provider: { userId, provider: "GITHUB" }, status: "CONNECTED" },
    include: { githubRepositories: { orderBy: SORT_SELECTION } },
  });
}

function summary(account, now = Date.now()) {
  return {
    connected: Boolean(account),
    connectionId: account?.id ?? null,
    login: account?.providerLogin ?? null,
    selections: account?.githubRepositories.map((repo) => ({
      repositoryId: repo.repositoryId,
      name: repo.name,
      url: repo.url,
      unavailable: Boolean(repo.unavailableAt),
      verificationExpired: now - repo.lastVerifiedAt.getTime() >= DISPLAY_LIMIT,
    })) ?? [],
  };
}

export const featuredProfileSelect = {
  where: { provider: "GITHUB", status: "CONNECTED" },
  select: {
    providerLogin: true,
    githubRepositories: {
      orderBy: SORT_SELECTION,
      select: { name: true, url: true, description: true, language: true, lastVerifiedAt: true, unavailableAt: true },
    },
  },
};

export function featuredProfileGitHubUrl(user) {
  const login = user.externalAccounts?.[0]?.providerLogin;
  return login ? `https://github.com/${encodeURIComponent(login)}` : null;
}

export function featuredProfileCards(user, now = Date.now()) {
  return (user.externalAccounts?.[0]?.githubRepositories ?? [])
    .filter((repo) => !repo.unavailableAt && now - repo.lastVerifiedAt.getTime() < DISPLAY_LIMIT)
    .map(({ name, url, description, language }) => ({ name, url, description, language }));
}

export async function githubSettings(prisma, userId) {
  return summary(await connectedAccount(prisma, userId));
}

export async function listGitHubRepositories(prisma, github, userId, page) {
  const requested = page === undefined ? 1 : typeof page === "string" && /^\d{1,5}$/.test(page) ? Number(page) : 0;
  if (requested < 1) throw ApiError.fromCode("INVALID_INPUT", "페이지 번호를 확인해 주세요.");
  const account = await connectedAccount(prisma, userId);
  if (!account) throw ApiError.fromCode("GITHUB_NOT_CONNECTED");
  return github.listRepositories(account.providerUserId, requested);
}

export async function saveFeaturedRepositories(prisma, github, auth, repositoryIds) {
  if (!Array.isArray(repositoryIds) || repositoryIds.length > MAX_FEATURED ||
      repositoryIds.some((id) => typeof id !== "string" || !githubId(id)) ||
      new Set(repositoryIds).size !== repositoryIds.length) {
    throw ApiError.fromCode("INVALID_INPUT", "서로 다른 공개 저장소를 최대 3개 선택해 주세요.", { field: "repositoryIds" });
  }
  const account = await connectedAccount(prisma, auth.userId);
  if (!account) throw ApiError.fromCode("GITHUB_NOT_CONNECTED");
  const repositories = await Promise.all(repositoryIds.map(async (id) => {
    const repository = await github.getRepository(id, account.providerUserId);
    if (!repository) return null;
    const { ownerLogin, ...metadata } = repository;
    const lastVerifiedAt = new Date();
    return { ownerLogin, metadata, lastVerifiedAt };
  }));
  if (repositories.some((repo) => !repo)) {
    throw ApiError.fromCode("INVALID_INPUT", "선택한 저장소 중 사용할 수 없는 항목이 있습니다.", { field: "repositoryIds" });
  }
  const latestVerification = repositories.reduce((latest, repo) =>
    !latest || repo.lastVerifiedAt >= latest.lastVerifiedAt ? repo : latest, null);
  return prisma.$transaction(async (tx) => {
    await lockGitHubSettings(tx, auth);
    const current = await tx.userExternalAccount.findUnique({
      where: { id: account.id, status: "CONNECTED" },
      select: { selectionVersion: true },
    });
    if (!current) throw ApiError.fromCode("GITHUB_NOT_CONNECTED");
    const updated = await tx.userExternalAccount.updateMany({
      where: { id: account.id, selectionVersion: account.selectionVersion },
      data: { selectionVersion: { increment: 1 }, providerLogin: latestVerification?.ownerLogin ?? account.providerLogin },
    });
    if (!updated.count) throw ApiError.fromCode("GITHUB_SELECTION_CONFLICT");
    await tx.gitHubRepository.deleteMany({ where: { accountId: account.id } });
    if (repositories.length) {
      await tx.gitHubRepository.createMany({
        data: repositories.map(({ metadata, lastVerifiedAt }, position) => ({
          ...metadata,
          accountId: account.id,
          position,
          lastVerifiedAt,
          nextCheckAt: new Date(lastVerifiedAt.getTime() + CHECK_INTERVAL),
        })),
      });
    }
    return summary(await connectedAccount(tx, auth.userId));
  });
}

export async function syncFeaturedRepositories(prisma, github, { now = Date.now, limit = 50 } = {}) {
  const due = await prisma.gitHubRepository.findMany({
    where: {
      unavailableAt: null,
      nextCheckAt: { lte: new Date(now()) },
      account: { status: "CONNECTED", user: { status: "ACTIVE" } },
    },
    include: { account: { select: { providerUserId: true } } },
    orderBy: [{ nextCheckAt: "asc" }, { id: "asc" }],
    take: limit,
  });

  for (const current of due) {
    const retryAt = new Date(now() + HOUR);
    const claim = await prisma.gitHubRepository.updateMany({
      where: { id: current.id, nextCheckAt: current.nextCheckAt, unavailableAt: null },
      data: { nextCheckAt: retryAt },
    });
    if (claim.count !== 1) continue;
    let repo;
    try {
      repo = await github.getRepository(current.repositoryId, current.account.providerUserId);
    } catch (error) {
      if (error?.code !== "SERVICE_UNAVAILABLE") throw error;
      continue;
    }
    const verifiedAt = new Date(now());
    await prisma.$transaction(async (tx) => {
      // Serialize application with saves, which can replace the selection row.
      const [account] = await tx.$queryRaw`
        SELECT id FROM "user_external_accounts"
        WHERE id = ${current.accountId}::uuid AND status = 'connected'
        FOR UPDATE
      `;
      if (!account) return;
      const { ownerLogin, ...metadata } = repo ?? {};
      const applied = await tx.gitHubRepository.updateMany({
        where: {
          accountId: current.accountId,
          repositoryId: current.repositoryId,
          unavailableAt: null,
          lastVerifiedAt: repo ? { lt: verifiedAt } : { lte: verifiedAt },
        },
        data: repo ? {
          ...metadata,
          lastVerifiedAt: verifiedAt,
          nextCheckAt: new Date(now() + CHECK_INTERVAL),
        } : { unavailableAt: verifiedAt },
      });
      if (!applied.count) return;
      const newerVerification = ownerLogin && await tx.gitHubRepository.findFirst({
        where: { accountId: current.accountId, lastVerifiedAt: { gt: verifiedAt } },
        select: { id: true },
      });
      await tx.userExternalAccount.update({
        where: { id: current.accountId },
        data: {
          selectionVersion: { increment: 1 },
          ...(ownerLogin && !newerVerification && { providerLogin: ownerLogin }),
        },
      });
    });
  }
}

export function startFeaturedRepositorySync(prisma, github) {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      await syncFeaturedRepositories(prisma, github);
    } catch (error) {
      console.error("GitHub 대표 프로젝트 동기화 실패", { code: error?.code });
    } finally {
      running = false;
    }
  }
  void run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
