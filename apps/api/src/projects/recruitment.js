import { runSerializable } from "../db/serializable.js";
import { ApiError } from "../errors.js";
import { isUuid } from "./service.js";

export async function closeRecruitment(db, actorId, projectId) {
  if (!isUuid(projectId)) throw ApiError.fromCode("INVALID_PROJECT_ID");
  return runSerializable(db, async (tx) => {
    const project = await tx.project.findUnique({ where: { id: projectId.toLowerCase() },
      select: { id: true, ownerId: true, recruitmentManuallyClosedAt: true } });
    if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
    if (project.ownerId !== actorId) throw ApiError.fromCode("FORBIDDEN");
    const closedAt = project.recruitmentManuallyClosedAt ?? new Date();
    if (!project.recruitmentManuallyClosedAt) await tx.project.update({ where: { id: project.id },
      data: { recruitmentManuallyClosedAt: closedAt } });
    return { projectId: project.id, recruitmentStatus: "closed", closedAt };
  });
}
