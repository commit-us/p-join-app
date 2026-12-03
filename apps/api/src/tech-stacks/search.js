const MAX_RESULTS = 100;

export async function searchTechStacks(request, response) {
  const { search } = request.query;
  if (search !== undefined && typeof search !== "string") {
    return response.status(400).json({
      error: {
        code: "INVALID_SEARCH_QUERY",
        message: "search는 문자열이어야 합니다.",
      },
    });
  }

  const keyword = search?.trim().replace(/[\\%_]/g, "\\$&");
  const { prisma } = await import("../db/client.js");
  const stacks = await prisma.techStack.findMany({
    where: keyword
      ? {
          OR: [
            { name: { contains: keyword, mode: "insensitive" } },
            { searchKeywords: { contains: keyword, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { name: "asc" },
    take: MAX_RESULTS,
    select: { id: true, name: true, searchKeywords: true, logoUrl: true },
  });

  return response.json({
    data: {
      items: stacks.map(({ id, name, searchKeywords, logoUrl }) => ({
        techStackId: id,
        name,
        searchKeywords,
        officialLogoUrl: logoUrl,
      })),
    },
  });
}
