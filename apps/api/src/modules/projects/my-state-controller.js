import { getPrisma } from "../../middleware/reaction-request.js";

export async function get(request, response) {
  const prisma = getPrisma(request);
  const identity = {
    userId: response.locals.authenticatedUserId,
    projectId: request.params.projectId,
  };
  const where = { userId_projectId: identity };
  const [like, bookmark, application] = await Promise.all([
    prisma.like.findUnique({ where, select: { userId: true } }),
    prisma.bookmark.findUnique({ where, select: { userId: true } }),
    prisma.application.findUnique({
      where: { projectId_applicantId: { projectId: identity.projectId, applicantId: identity.userId } },
      select: { id: true, status: true },
    }),
  ]);

  response.set("Cache-Control", "private, no-store");
  return response.json({
    data: {
      isLiked: Boolean(like),
      isBookmarked: Boolean(bookmark),
      myApplication: application ? { applicationId: application.id, status: application.status } : null,
    },
  });
}
