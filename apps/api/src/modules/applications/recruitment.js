import { ApiError } from "../../errors.js";

export async function readRecruitmentState(tx, project) {
  const owner = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: project.ownerId } }, select: { userId: true },
  });
  if (!owner) throw new ApiError(500, "PROJECT_MEMBERSHIP_INCONSISTENT", "프로젝트 오너 멤버 행이 없습니다.");
  const count = await tx.projectMember.count({ where: { projectId: project.id } });
  return { manuallyClosed: project.recruitmentManuallyClosedAt !== null,
    capacityReached: project.recruitmentTarget !== null && count >= project.recruitmentTarget };
}
