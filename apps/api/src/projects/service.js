const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["active", "completed", "stopped"]);
const DATE_FIELDS = {
  recruitmentEndAt: "recruitmentEndDate",
  projectStartAt: "projectStartDate",
  projectEndAt: "projectEndDate",
};
const PROJECT_FIELDS = {
  id: true,
  title: true,
  description: true,
  detailTitle: true,
  detailDescription: true,
  coverImageUrl: true,
  lifecycleStatus: true,
  recruitmentEndDate: true,
  projectStartDate: true,
  projectEndDate: true,
  createdAt: true,
  updatedAt: true,
  projectTechStacks: {
    orderBy: [{ displayOrder: "asc" }, { techStackId: "asc" }],
    select: { techStackId: true, displayOrder: true, techStack: { select: { name: true } } },
  },
};

function fail(status, code) {
  throw Object.assign(new Error(code), { status, code });
}

function isUuid(value) {
  return typeof value === "string" && UUID.test(value);
}

function requireActor(actorId) {
  if (!isUuid(actorId)) fail(401, "UNAUTHENTICATED");
  return actorId.toLowerCase();
}

function projectResult({
  recruitmentEndDate, projectStartDate, projectEndDate, projectTechStacks, ...project
}) {
  return {
    ...project,
    recruitmentEndAt: recruitmentEndDate?.toISOString().slice(0, 10) ?? null,
    projectStartAt: projectStartDate?.toISOString().slice(0, 10) ?? null,
    projectEndAt: projectEndDate?.toISOString().slice(0, 10) ?? null,
    techStacks: projectTechStacks.map(({ techStack, ...selection }) => ({
      ...selection,
      name: techStack.name,
    })),
  };
}

function parsePageValue(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) fail(400, "INVALID_PAGINATION");
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) fail(400, "INVALID_PAGINATION");
  return number;
}

// actorId must come from the caller's verified authentication context.
export async function listOwnedProjects(prisma, actorId, query = {}) {
  const ownerId = requireActor(actorId);
  const { sort = "createdAt_desc", status } = query;
  const page = parsePageValue(query.page, 1);
  const size = parsePageValue(query.size, 20);
  const skip = (page - 1) * size;
  if (size > 100 || skip > 2_147_483_647 || sort !== "createdAt_desc" ||
      (status !== undefined && !STATUSES.has(status))) {
    fail(400, "INVALID_PAGINATION");
  }

  const where = { ownerId, lifecycleStatus: status };
  const [items, total] = await prisma.$transaction([
    prisma.project.findMany({
      where,
      skip,
      take: size,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: PROJECT_FIELDS,
    }),
    prisma.project.count({ where }),
  ], { isolationLevel: "RepeatableRead" });

  return { items: items.map(projectResult), page, size, total, totalPages: Math.ceil(total / size) };
}

function parseOptionalDate(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    fail(400, "INVALID_PROJECT_INPUT");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    fail(400, "INVALID_PROJECT_INPUT");
  }
  return date;
}

function parseOptionalDetail(field, value) {
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim()) fail(400, "INVALID_PROJECT_INPUT");
  const text = value.trim();
  if (field === "coverImageUrl") {
    const url = URL.parse(text);
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      fail(400, "INVALID_PROJECT_INPUT");
    }
  }
  return text;
}

function parseProjectChanges(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length) {
    fail(400, "INVALID_PROJECT_INPUT");
  }

  const data = {};
  let techStackIds;
  for (const [field, value] of Object.entries(input)) {
    if (field === "techStackIds") {
      if (!Array.isArray(value) || value.length > 10 || !value.every(isUuid)) {
        fail(400, "INVALID_TECH_STACK");
      }
      techStackIds = value.map((id) => id.toLowerCase());
      if (new Set(techStackIds).size !== techStackIds.length) fail(400, "INVALID_TECH_STACK");
    } else if (Object.hasOwn(DATE_FIELDS, field)) {
      data[DATE_FIELDS[field]] = parseOptionalDate(value);
    } else if (field === "title" || field === "description") {
      const [min, max] = field === "title" ? [2, 100] : [10, 5000];
      const text = typeof value === "string" ? value.trim() : "";
      const length = [...text].length;
      if (length < min || length > max) fail(400, "INVALID_PROJECT_INPUT");
      data[field] = text;
    } else if (["detailTitle", "detailDescription", "coverImageUrl"].includes(field)) {
      data[field] = parseOptionalDetail(field, value);
    } else {
      fail(400, "INVALID_PROJECT_INPUT");
    }
  }
  return { data, techStackIds };
}

function validateProjectPeriod(start, end) {
  if (start && end && start > end) {
    fail(400, "INVALID_PROJECT_INPUT");
  }
}

async function techStackRows(tx, ids) {
  if (!ids.length) return [];
  const count = await tx.techStack.count({ where: { id: { in: ids } } });
  if (count !== ids.length) fail(400, "INVALID_TECH_STACK");
  return ids.map((techStackId, displayOrder) => ({ techStackId, displayOrder }));
}

export async function createOwnedProject(prisma, actorId, input) {
  const ownerId = requireActor(actorId);
  const { data, techStackIds = [] } = parseProjectChanges(input);
  if (!data.title || !data.description) fail(400, "INVALID_PROJECT_INPUT");
  validateProjectPeriod(data.projectStartDate, data.projectEndDate);

  return prisma.$transaction(async (tx) => {
    if (!tx.projectMember) throw new Error("The shared ProjectMember model is required");
    const selections = await techStackRows(tx, techStackIds);
    const project = await tx.project.create({
      data: {
        ...data,
        ownerId,
        lifecycleStatus: "active",
        projectTechStacks: { create: selections },
      },
      select: PROJECT_FIELDS,
    });
    // Membership is required even when the project has no selected technologies.
    await tx.projectMember.create({
      data: { projectId: project.id, userId: ownerId, joinedAt: project.createdAt },
    });
    return projectResult(project);
  });
}

export async function updateOwnedProject(prisma, actorId, projectId, input) {
  const ownerId = requireActor(actorId);
  if (!isUuid(projectId)) fail(400, "INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  const { data, techStackIds } = parseProjectChanges(input);

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.project.findUnique({
          where: { id },
          select: { ownerId: true, projectStartDate: true, projectEndDate: true },
        });
        if (!current) fail(404, "PROJECT_NOT_FOUND");
        if (current.ownerId !== ownerId) fail(403, "FORBIDDEN");

        const start = data.projectStartDate === undefined
          ? current.projectStartDate : data.projectStartDate;
        const end = data.projectEndDate === undefined
          ? current.projectEndDate : data.projectEndDate;
        validateProjectPeriod(start, end);

        let projectTechStacks;
        if (techStackIds !== undefined) {
          const selections = await techStackRows(tx, techStackIds);
          projectTechStacks = {
            deleteMany: {},
            create: selections,
          };
        }

        const updated = await tx.project.update({
          where: { id, ownerId },
          data: { ...data, projectTechStacks },
          select: PROJECT_FIELDS,
        });
        return projectResult(updated);
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code !== "P2034" || attempt === 3) throw error;
    }
  }
}

async function rejectUnchangedProject(prisma, id, ownerId, conflictCode) {
  const project = await prisma.project.findUnique({ where: { id }, select: { ownerId: true } });
  if (!project) fail(404, "PROJECT_NOT_FOUND");
  if (project.ownerId !== ownerId) fail(403, "FORBIDDEN");
  fail(409, conflictCode);
}

export async function changeOwnedProjectStatus(prisma, actorId, projectId, input) {
  const ownerId = requireActor(actorId);
  if (!isUuid(projectId)) fail(400, "INVALID_PROJECT_ID");
  if (!input || Object.keys(input).length !== 1 || !STATUSES.has(input.lifecycleStatus)) {
    fail(400, "INVALID_STATUS");
  }
  const id = projectId.toLowerCase();
  const { lifecycleStatus } = input;
  if (lifecycleStatus !== "active") {
    const [updated] = await prisma.project.updateManyAndReturn({
      where: { id, ownerId, lifecycleStatus: "active" },
      data: { lifecycleStatus },
      select: { id: true, lifecycleStatus: true, updatedAt: true },
    });
    if (updated) return { projectId: updated.id, lifecycleStatus: updated.lifecycleStatus, updatedAt: updated.updatedAt };
  }
  return rejectUnchangedProject(prisma, id, ownerId, "INVALID_STATUS_TRANSITION");
}

export async function deleteOwnedProject(prisma, actorId, projectId) {
  const ownerId = requireActor(actorId);
  if (!isUuid(projectId)) fail(400, "INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  let deleted;
  try {
    // Project-owned rows, including applications and memberships, must cascade through their foreign keys.
    deleted = await prisma.project.deleteMany({ where: { id, ownerId } });
  } catch (error) {
    if (error.code === "P2003") fail(409, "DELETE_CONFLICT");
    throw error;
  }
  if (!deleted.count) await rejectUnchangedProject(prisma, id, ownerId, "DELETE_CONFLICT");
}
