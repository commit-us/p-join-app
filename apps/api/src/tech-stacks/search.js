import { ApiError } from "../errors.js";

const MAX_RESULTS = 100;

export async function searchTechStacks(request, response) {
  const { search } = request.query;
  if (search !== undefined && typeof search !== "string") {
    throw ApiError.fromCode("INVALID_SEARCH_QUERY");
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
