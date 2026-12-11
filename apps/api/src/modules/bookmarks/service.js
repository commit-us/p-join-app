import { Buffer } from "node:buffer";

export async function listBookmarks(prisma, { userId, limit, cursor }) {
  const where = { userId };
  if (cursor) {
    where.OR = [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, projectId: { lt: cursor.projectId } },
    ];
  }

  const rows = await prisma.bookmark.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { projectId: "desc" }],
    select: {
      projectId: true,
      createdAt: true,
      project: {
        select: {
          title: true,
          description: true,
          lifecycleStatus: true,
          recruitmentEndDate: true,
        },
      },
    },
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const items = page.map(({ projectId, createdAt, project }) => ({
    projectId,
    title: project.title,
    description: project.description,
    lifecycleStatus: project.lifecycleStatus,
    recruitmentEndAt: project.recruitmentEndDate?.toISOString().slice(0, 10) ?? null,
    bookmarkedAt: createdAt,
  }));

  let nextCursor = null;
  if (rows.length > limit) {
    const { projectId, createdAt } = page.at(-1);
    nextCursor = Buffer.from(JSON.stringify({ projectId, createdAt })).toString("base64url");
  }

  return { items, nextCursor };
}
