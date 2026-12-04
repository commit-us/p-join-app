export async function addLike(prisma, identity) {
  const [result, likeCount] = await prisma.$transaction([
    prisma.like.createMany({ data: identity, skipDuplicates: true }),
    prisma.like.count({ where: { projectId: identity.projectId } }),
  ]);

  return { created: result.count > 0, likeCount };
}

export async function removeLike(prisma, identity) {
  const [, likeCount] = await prisma.$transaction([
    prisma.like.deleteMany({ where: identity }),
    prisma.like.count({ where: { projectId: identity.projectId } }),
  ]);

  return { likeCount };
}
