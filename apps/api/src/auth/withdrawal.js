import { runSerializable } from "../db/serializable.js";
import { ApiError } from "../errors.js";

export async function withdrawalBlockers(prisma, userId) {
  const projects = await prisma.project.findMany({
    where: {
      lifecycleStatus: "active",
      OR: [{ ownerId: userId }, { projectMembers: { some: { userId } } }],
    },
    select: { id: true, title: true, ownerId: true },
    orderBy: { id: "asc" },
  });
  return projects.map(({ id, title, ownerId }) => ({
    id, title, action: ownerId === userId ? "transfer" : "leave",
  }));
}

export async function withdraw(prisma, userId) {
  return runSerializable(prisma, async (tx) => {
    const account = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (account?.status !== "ACTIVE") throw ApiError.fromCode("UNAUTHENTICATED");

    const blockers = await withdrawalBlockers(tx, userId);
    if (blockers.length) return blockers;

    const result = await tx.user.updateMany({
      where: { id: userId, status: "ACTIVE" },
      data: { status: "WITHDRAWN", withdrawnAt: new Date(), authVersion: { increment: 1 } },
    });
    if (!result.count) throw ApiError.fromCode("UNAUTHENTICATED");
    await tx.session.deleteMany({ where: { userId } });
    return [];
  });
}

export async function purgeWithdrawnAccounts(prisma, storage, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const users = await prisma.user.findMany({
    where: {
      status: "WITHDRAWN", withdrawnAt: { lte: cutoff }, personalDataPurgedAt: null,
    },
    select: { id: true, profileImageKey: true },
  });
  const failures = [];
  for (const user of users) {
    try {
      await prisma.$transaction(async (tx) => {
        const result = await tx.user.updateMany({
          where: { id: user.id, personalDataPurgedAt: null },
          data: {
            nickname: null, loginId: null, email: null, passwordHash: null,
            bio: null, portfolioUrl: null, profileImageKey: null, techStackIds: [],
            personalDataPurgedAt: now, pendingAvatarDeletionKey: user.profileImageKey,
          },
        });
        if (result.count) await tx.userExternalAccount.deleteMany({ where: { userId: user.id } });
      });
    } catch (error) {
      failures.push(error);
    }
  }
  const pending = await prisma.user.findMany({
    where: { pendingAvatarDeletionKey: { not: null } },
    select: { id: true, pendingAvatarDeletionKey: true },
  });
  for (const { id, pendingAvatarDeletionKey } of pending) {
    try {
      await storage.delete(pendingAvatarDeletionKey);
      await prisma.user.updateMany({
        where: { id, pendingAvatarDeletionKey },
        data: { pendingAvatarDeletionKey: null },
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, "Account data purge failed");
}
