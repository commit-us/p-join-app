import { touchSessionAfterCommit } from "../../auth/session.js";
import { getPrisma } from "../../middleware/reaction-request.js";
import { addLike, removeLike } from "./service.js";

export async function register(request, response) {
  const prisma = getPrisma(request);
  const identity = {
    userId: response.locals.authenticatedUserId,
    projectId: request.params.projectId,
  };
  const { created, likeCount } = await addLike(prisma, identity);
  await touchSessionAfterCommit(prisma, request.auth.sessionId);

  return response.status(created ? 201 : 200).json({
    data: { isLiked: true, likeCount },
  });
}

export async function remove(request, response) {
  const prisma = getPrisma(request);
  const identity = {
    userId: response.locals.authenticatedUserId,
    projectId: request.params.projectId,
  };
  const { likeCount } = await removeLike(prisma, identity);
  await touchSessionAfterCommit(prisma, request.auth.sessionId);

  return response.json({ data: { isLiked: false, likeCount } });
}
