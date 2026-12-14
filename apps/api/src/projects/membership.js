import { runSerializable } from "../db/serializable.js";
import { ApiError } from "../errors.js";
import { isUuid, PROJECT_FIELDS, projectResult } from "./service.js";

export async function membershipSettings(db, actorId, projectId) {
  if (!isUuid(projectId)) {
    throw ApiError.fromCode("INVALID_PROJECT_ID");
  }
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: {
      ownerId: true,
      title: true,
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
  return { title: project.title, actorId, isOwner, candidates: isOwner ? members.filter(({ id }) => id !== actorId) : [] };
}

export function changeMembership(db, actorId, projectId, { action, newOwnerId }) {
  return runSerializable(db, async (tx) => {
    const actor = await tx.user.findUnique({ where: { id: actorId }, select: { status: true } });
    if (actor?.status !== "ACTIVE") throw ApiError.fromCode("UNAUTHENTICATED");

    projectId = isUuid(projectId) ? projectId.toLowerCase() : projectId;
    const settings = await membershipSettings(tx, actorId, projectId);
    if (action === "leave") {
      if (settings.isOwner) {
        throw new ApiError(409, "OWNERSHIP_TRANSFER_REQUIRED", "프로젝트에서 나가기 전에 소유권을 이전해 주세요.");
      }
      await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId: actorId } } });
      return;
    }
    if (action !== "transfer") throw ApiError.fromCode("INVALID_INPUT", "멤버 설정 작업을 확인해 주세요.");
    if (!settings.isOwner) throw ApiError.fromCode("FORBIDDEN");
    if (!isUuid(newOwnerId)) {
      throw ApiError.fromCode("INVALID_INPUT", "소유권을 이전할 멤버를 확인해 주세요.");
    }
    const ownerId = newOwnerId.toLowerCase();
    if (ownerId === actorId) {
      throw new ApiError(409, "ALREADY_PROJECT_OWNER", "이미 프로젝트 소유자입니다.");
    }
    if (!settings.candidates.some(({ id }) => id === ownerId)) {
      throw new ApiError(404, "PROJECT_MEMBER_NOT_FOUND", "소유권을 이전할 멤버를 찾을 수 없습니다.");
    }
    const project = await tx.project.update({
      where: { id: projectId },
      data: { ownerId },
      select: { ...PROJECT_FIELDS, ownerId: true },
    });
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId, userId: actorId } },
      create: { projectId, userId: actorId, joinedAt: new Date() },
      update: {},
    });
    return projectResult(project);
  });
}

export function removeProjectMember(db, actorId, projectId, userId) {
  if (!isUuid(userId)) throw ApiError.fromCode("INVALID_INPUT", "강퇴할 멤버를 확인해 주세요.");
  userId = userId.toLowerCase();
  return runSerializable(db, async tx => {
    if (!isUuid(projectId)) throw ApiError.fromCode("INVALID_PROJECT_ID");
    const project = await tx.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true } });
    if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
    if (project.ownerId !== actorId) throw ApiError.fromCode("FORBIDDEN");
    if (userId === project.ownerId) {
      throw new ApiError(409, "OWNERSHIP_TRANSFER_REQUIRED", "현재 소유자는 강퇴할 수 없습니다.");
    }
    const { count } = await tx.projectMember.deleteMany({ where: { projectId: project.id, userId } });
    if (!count) throw new ApiError(404, "PROJECT_MEMBER_NOT_FOUND", "프로젝트 멤버를 찾을 수 없습니다.");
    await tx.projectMemberRemoval.create({ data: { projectId: project.id, userId, removedById: actorId } });
  });
}
