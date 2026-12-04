import { ApiError } from "../../errors.js";
import { getPrisma } from "../../middleware/reaction-request.js";

export async function get(request, response) {
  const { findMyApplication } = request.app.locals;
  if (typeof findMyApplication !== "function") {
    throw ApiError.fromCode("SERVICE_UNAVAILABLE", "현재 지원 상태를 조회할 수 없습니다.");
  }

  const prisma = getPrisma(request);
  const identity = {
    userId: response.locals.authenticatedUserId,
    projectId: request.params.projectId,
  };
  const where = { userId_projectId: identity };
  const [like, bookmark, application] = await Promise.all([
    prisma.like.findUnique({ where, select: { userId: true } }),
    prisma.bookmark.findUnique({ where, select: { userId: true } }),
    findMyApplication(identity),
  ]);

  response.set("Cache-Control", "private, no-store");
  return response.json({
    data: {
      isLiked: Boolean(like),
      isBookmarked: Boolean(bookmark),
      myApplication: application
        ? { applicationId: application.applicationId, status: application.status }
        : null,
    },
  });
}
