import { runSerializable } from "../db/serializable.js";
import { ApiError } from "../errors.js";

export async function withdrawalBlockers(prisma, userId) {
  const projects = await prisma.project.findMany({
    where: {
      lifecycleStatus: "active",
      OR: [{ ownerId: userId }, { projectMembers: { some: { userId } } }],
    },
    select: {
      id: true, title: true, ownerId: true,
      projectMembers: { where: { userId: { not: userId }, user: { status: "ACTIVE" } }, select: { userId: true } },
    },
    orderBy: { id: "asc" },
  });
  return projects.map(({ id, title, ownerId, projectMembers }) => ({
    id, title, action: ownerId !== userId ? "leave" : projectMembers.length ? "transfer" : "delete",
  }));
}

export async function withdraw(prisma, userId, confirmedProjectIds = []) {
  return runSerializable(prisma, async (tx) => {
    const account = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (account?.status !== "ACTIVE") throw ApiError.fromCode("UNAUTHENTICATED");

    const blockers = await withdrawalBlockers(tx, userId);
    const required = blockers.filter(({ action }) => action !== "delete");
    const deletions = blockers.filter(({ action }) => action === "delete");
    const confirmed = Array.isArray(confirmedProjectIds) ? confirmedProjectIds : [];
    if (required.length) return blockers;
    if (confirmed.length !== deletions.length ||
        deletions.some(({ id }) => !confirmed.includes(id))) {
      throw new ApiError(409, "WITHDRAWAL_CHANGED", "삭제 대상이 변경되었습니다. 탈퇴 조건을 다시 확인해 주세요.");
    }

    if (deletions.length) {
      await tx.project.deleteMany({ where: { id: { in: deletions.map(({ id }) => id) }, ownerId: userId } });
    }

    const result = await tx.user.updateMany({
      where: { id: userId, status: "ACTIVE" },
      data: { status: "WITHDRAWN", withdrawnAt: new Date(), authVersion: { increment: 1 } },
    });
    if (!result.count) throw ApiError.fromCode("UNAUTHENTICATED");
    await tx.session.deleteMany({ where: { userId } });
    await tx.notification.updateMany({ where: { actorId: userId, type: "APPLICATION_RECEIVED" },
      data: { message: "탈퇴한 사용자가 프로젝트에 지원했습니다." } });
    await tx.notification.updateMany({ where: { actorId: userId, type: "APPLICATION_CANCELLED" },
      data: { message: "탈퇴한 사용자가 프로젝트 지원을 취소했습니다." } });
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
