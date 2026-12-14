import { randomUUID } from "node:crypto";
import { ApiError } from "../../errors.js";
import { rethrowRegistrationError } from "../projects/reaction-project.js";

export async function addLike(prisma, identity) {
  return prisma.$transaction(async tx => {
    const result = await tx.like.createMany({ data: identity, skipDuplicates: true });
    if (result.count > 0) {
      const project = await tx.project.findUnique({
        where: { id: identity.projectId }, select: { id: true, ownerId: true, title: true },
      });
      if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
      if (project.ownerId !== identity.userId) {
        const actor = await tx.user.findUnique({ where: { id: identity.userId }, select: { nickname: true } });
        const now = new Date();
        await tx.notification.create({ data: {
          recipientId: project.ownerId,
          actorId: identity.userId,
          eventId: `like:${randomUUID()}`,
          type: "PROJECT_LIKED",
          message: `${actor?.nickname ?? "사용자"}님이 ${project.title} 프로젝트를 좋아합니다.`,
          targetType: "project",
          targetId: project.id,
          targetUrl: `/project/${project.id}`,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 30 * 86_400_000),
        } });
      }
    }

    const likeCount = await tx.like.count({ where: { projectId: identity.projectId } });
    return { created: result.count > 0, likeCount };
  }).catch(error => rethrowRegistrationError(prisma, identity.projectId, error));
}

export async function removeLike(prisma, identity) {
  const [, likeCount] = await prisma.$transaction([
    prisma.like.deleteMany({ where: identity }),
    prisma.like.count({ where: { projectId: identity.projectId } }),
  ]);

  return { likeCount };
}
