export function createProjectRoleLoader(prisma) {
  return async (projectId, userId) => {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
    if (!project) return 'NO_PROJECT';
    if (project.ownerId === userId) return 'OWNER';
    const member = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { userId: true } });
    return member ? 'MEMBER' : 'NONE';
  };
}
