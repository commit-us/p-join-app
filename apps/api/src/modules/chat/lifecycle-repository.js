import { ApiError } from "../../errors.js";

export function lifecycleRepository(db) {
  const ready = () => {
    if (!db.chatLifecycle || !db.chatPreference) {
      throw ApiError.fromCode("SERVICE_UNAVAILABLE", "채팅 종료 기능의 Prisma Client와 마이그레이션을 확인해 주세요.");
    }
  };
  const where = (scope) => scope.applicationId ? { applicationId: scope.applicationId } : { inquiryChatId: scope.inquiryChatId };
  return {
    async getChatState(scope, actor) {
      ready();
      const row = await db.chatLifecycle.findUnique({ where: where(scope),
        include: { preferences: { where: { userId: actor } } } });
      return { closedAt: row?.closedAt?.toISOString() ?? null, closedById: row?.closedById ?? null,
        leftAt: row?.preferences[0]?.leftAt?.toISOString() ?? null,
        pinnedAt: row?.preferences[0]?.pinnedAt?.toISOString() ?? null };
    },
    // The caller holds the same application/inquiry row lock as message writes.
    async leaveChat(scope, actor, at) {
      ready();
      const state = await db.chatLifecycle.upsert({ where: where(scope),
        create: scope, update: {} });
      await db.chatLifecycle.updateMany({ where: { id: state.id, closedAt: null },
        data: { closedAt: new Date(at), closedById: actor } });
      await db.chatPreference.upsert({ where: { lifecycleId_userId: { lifecycleId: state.id, userId: actor } },
        create: { lifecycleId: state.id, userId: actor, leftAt: new Date(at) },
        update: { leftAt: new Date(at), pinnedAt: null } });
    },
    async pinChat(scope, actor, pinned, at) {
      ready();
      const state = await db.chatLifecycle.upsert({ where: where(scope), create: scope, update: {} });
      const data = { pinnedAt: pinned ? new Date(at) : null };
      await db.chatPreference.upsert({ where: { lifecycleId_userId: { lifecycleId: state.id, userId: actor } },
        create: { lifecycleId: state.id, userId: actor, ...data }, update: data });
    },
    async findExistingInquiry(projectId, first, second) {
      const row = await db.projectInquiryChat.findFirst({ where: { projectId, OR: [
        { requesterId: first, participantId: second }, { requesterId: second, participantId: first },
      ] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
      return row?.id;
    },
    async findExistingApplication(projectId, first, second) {
      const row = await db.application.findFirst({ where: { projectId, OR: [
        { applicantId: first, ownerParticipantId: second }, { applicantId: second, ownerParticipantId: first },
      ] }, select: { id: true } });
      return row?.id;
    },
  };
}
