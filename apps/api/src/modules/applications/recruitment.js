import { ApiError } from "../../errors.js";

export async function readRecruitmentState(tx, project, applicantId) {
  const owner = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: project.ownerId } }, select: { userId: true },
  });
  if (!owner) throw new ApiError(500, "PROJECT_MEMBERSHIP_INCONSISTENT", "프로젝트 오너 멤버 행이 없습니다.");
  const member = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: applicantId } }, select: { userId: true },
  });
  const count = project.recruitmentTarget === null ? 0 : await tx.projectMember.count({ where: { projectId: project.id } });
  return { manuallyClosed: Boolean(project.recruitmentManuallyClosedAt || project.recruitmentClosedAt), alreadyMember: Boolean(member),
    capacityReached: project.recruitmentTarget !== null && count >= project.recruitmentTarget };
}
