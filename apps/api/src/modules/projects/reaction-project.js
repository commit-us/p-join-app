import { ApiError } from "../../errors.js";

export async function ensureProjectExists(prisma, projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true },
  });

  if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
}

export async function rethrowRegistrationError(prisma, projectId, error) {
  if (error?.code === "P2003") {
    // A project can be deleted after the route's initial existence check.
    await ensureProjectExists(prisma, projectId);
  }

  throw error;
}
