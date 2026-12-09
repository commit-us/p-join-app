import { ApiError } from "../errors.js";

export async function membershipSettings(db, actorId, projectId) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) {
    throw ApiError.fromCode("INVALID_PROJECT_ID");
  }
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: {
      ownerId: true,
      projectMembers: {
        where: { user: { status: "ACTIVE" } },
        select: { user: { select: { id: true, nickname: true } } },
      },
    },
  });
  if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
  const members = project.projectMembers.map(({ user }) => user);
  const isOwner = project.ownerId === actorId;
  if (!isOwner && !members.some(({ id }) => id === actorId)) {
    throw ApiError.fromCode("FORBIDDEN");
  }
  return { isOwner, candidates: isOwner ? members.filter(({ id }) => id !== actorId) : [] };
}

export function changeMembership(db, actorId, projectId, { action, targetId } = {}) {
  return db.$transaction(async (tx) => {
    const settings = await membershipSettings(tx, actorId, projectId);
    if (action === "leave" && !settings.isOwner) {
      await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId: actorId } } });
      return;
    }
    if (action !== "transfer" || !settings.candidates.some(({ id }) => id === targetId)) {
      throw ApiError.fromCode("INVALID_INPUT", "소유권을 이전할 멤버를 확인해 주세요.");
    }
    await tx.project.update({ where: { id: projectId }, data: { ownerId: targetId } });
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId, userId: actorId } },
      create: { projectId, userId: actorId, joinedAt: new Date() },
      update: {},
    });
  }, { isolationLevel: "Serializable" });
}
