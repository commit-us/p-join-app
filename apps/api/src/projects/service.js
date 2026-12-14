import { Prisma } from "@prisma/client";
import { ApiError } from "../errors.js";
import { featuredProfileCards, featuredProfileGitHubUrl, featuredProfileSelect } from "../github/repositories.js";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LATEST_SORT = "createdAt_desc";
const LIKES_SORT = "likeCount_desc";
const KOREA_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const STATUSES = new Set(["active", "completed", "stopped"]);
const DATE_FIELDS = {
  recruitmentEndAt: "recruitmentEndDate",
  projectStartAt: "projectStartDate",
  projectEndAt: "projectEndDate",
};
export const PROJECT_FIELDS = {
  id: true,
  title: true,
  description: true,
  detailTitle: true,
  detailDescription: true,
  lifecycleStatus: true,
  recruitmentEndDate: true,
  recruitmentClosedAt: true,
  projectStartDate: true,
  projectEndDate: true,
  createdAt: true,
  updatedAt: true,
  projectTechStacks: {
    orderBy: [{ displayOrder: "asc" }, { techStackId: "asc" }],
    select: { techStackId: true, displayOrder: true, techStack: { select: { name: true } } },
  },
};

const OWNED_PROJECT_FIELDS = {
  ...PROJECT_FIELDS,
  recruitmentTarget: true,
  collaborationLinks: true,
};

const PUBLIC_PROJECT_FIELDS = {
  ...PROJECT_FIELDS,
  recruitmentManuallyClosedAt: true,
  ownerId: true,
  _count: { select: { likes: true } },
  projectTechStacks: {
    ...PROJECT_FIELDS.projectTechStacks,
    select: {
      ...PROJECT_FIELDS.projectTechStacks.select,
      techStack: { select: { name: true, logoUrl: true } },
    },
  },
};
const PUBLIC_OWNER_FIELDS = { id: true, nickname: true, profileImageKey: true, status: true };

function fail(code, message) {
  throw ApiError.fromCode(code, message);
}

export function isUuid(value) {
  return typeof value === "string" && UUID.test(value);
}

function requireActor(actorId) {
  if (!isUuid(actorId)) fail("UNAUTHENTICATED");
  return actorId.toLowerCase();
}

export function projectResult({
  recruitmentEndDate, projectStartDate, projectEndDate, projectTechStacks, ...project
}) {
  return {
    ...project,
    ...(project.collaborationLinks && {
      collaborationLinks: project.collaborationLinks.map(({ title, name, url }) => ({ title: title ?? name, url })),
    }),
    recruitmentEndAt: recruitmentEndDate?.toISOString().slice(0, 10) ?? null,
    projectStartAt: projectStartDate?.toISOString().slice(0, 10) ?? null,
    projectEndAt: projectEndDate?.toISOString().slice(0, 10) ?? null,
    techStacks: projectTechStacks.map(({ techStack, ...selection }) => ({
      ...selection,
      name: techStack.name,
      ...(Object.hasOwn(techStack, "logoUrl") && { officialLogoUrl: techStack.logoUrl }),
    })),
  };
}

function parsePageValue(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) fail("INVALID_PAGINATION");
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) fail("INVALID_PAGINATION");
  return number;
}

function invalidQuery() {
  throw new ApiError(400, "INVALID_QUERY", "프로젝트 검색 조건을 확인해 주세요.");
}

function parsePublicCursor(cursor, sort) {
  if (cursor === undefined) return undefined;
  if (typeof cursor !== "string" || cursor.length > 240 || !/^[\w-]+$/.test(cursor)) {
    fail("INVALID_CURSOR", "유효하지 않은 커서입니다.");
  }
  try {
    const bytes = Buffer.from(cursor, "base64url");
    const { projectId, createdAt, sort: cursorSort, likeCount } = JSON.parse(bytes.toString("utf8"));
    const date = new Date(createdAt);
    const matchesSort = sort === LIKES_SORT
      ? cursorSort === LIKES_SORT && Number.isSafeInteger(likeCount) && likeCount >= 0
      : cursorSort === undefined && likeCount === undefined;
    if (matchesSort && bytes.toString("base64url") === cursor && isUuid(projectId) &&
        date.toISOString() === createdAt) {
      return { projectId, createdAt: date, likeCount };
    }
  } catch {
    // Malformed payloads use the same public error as invalid cursor fields.
  }
  fail("INVALID_CURSOR", "유효하지 않은 커서입니다.");
}

function recruitmentFilter(status, today) {
  if (status === "open") {
    return {
      lifecycleStatus: "active",
      recruitmentClosedAt: null,
      recruitmentManuallyClosedAt: null,
      OR: [{ recruitmentEndDate: null }, { recruitmentEndDate: { gte: today } }],
    };
  }
  if (status === "closed") {
    return {
      OR: [
        { lifecycleStatus: { in: ["completed", "stopped"] } },
        { recruitmentClosedAt: { not: null } },
        { recruitmentManuallyClosedAt: { not: null } },
        { lifecycleStatus: "active", recruitmentEndDate: { lt: today } },
      ],
    };
  }
  return {};
}

async function findProjectsByLikes(prisma, { keyword, selectedIds, status, today, after, take, select }) {
  const filters = [];
  if (keyword) {
    const pattern = `%${keyword}%`;
    filters.push(Prisma.sql`(
      p.title ILIKE ${pattern}
      OR EXISTS (
        SELECT 1 FROM project_tech_stacks pts
        JOIN tech_stacks ts ON ts.id = pts.tech_stack_id
        WHERE pts.project_id = p.id
          AND (ts.name ILIKE ${pattern} OR ts.search_keywords ILIKE ${pattern})
      )
    )`);
  }
  if (selectedIds.length) {
    filters.push(Prisma.sql`(
      SELECT COUNT(*) FROM project_tech_stacks pts
      WHERE pts.project_id = p.id
        AND pts.tech_stack_id IN (${Prisma.join(selectedIds.map((id) => Prisma.sql`${id}::uuid`))})
    ) = ${selectedIds.length}`);
  }
  const date = today.toISOString().slice(0, 10);
  if (status === "open") {
    filters.push(Prisma.sql`p.lifecycle_status = 'active' AND p.recruitment_closed_at IS NULL
      AND p.recruitment_manually_closed_at IS NULL
      AND (p.recruitment_end_date IS NULL OR p.recruitment_end_date >= ${date}::date)`);
  }
  if (status === "closed") {
    filters.push(Prisma.sql`(p.lifecycle_status IN ('completed', 'stopped') OR p.recruitment_closed_at IS NOT NULL
      OR p.recruitment_manually_closed_at IS NOT NULL
      OR (p.lifecycle_status = 'active' AND p.recruitment_end_date < ${date}::date))`);
  }
  const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}` : Prisma.empty;
  const seek = after ? Prisma.sql`
    WHERE (like_count, created_at, id) <
          (${after.likeCount}::bigint, ${after.createdAt.toISOString()}::timestamp, ${after.projectId}::uuid)
  ` : Prisma.empty;

  // Rank and hydrate within one snapshot so the returned counts match the cursor.
  return prisma.$transaction(async (tx) => {
    const ranked = await tx.$queryRaw`
      SELECT id FROM (
        SELECT p.id, p.created_at,
          (SELECT COUNT(*) FROM likes WHERE project_id = p.id) AS like_count
        FROM projects p
        ${where}
      ) ranked
      ${seek}
      ORDER BY like_count DESC, created_at DESC, id DESC
      LIMIT ${take}
    `;
    if (!ranked.length) return [];

    const projects = await tx.project.findMany({
      where: { id: { in: ranked.map(({ id }) => id) } },
      select,
    });
    const projectsById = new Map(projects.map((project) => [project.id, project]));
    return ranked.map(({ id }) => projectsById.get(id));
  }, { isolationLevel: "RepeatableRead" });
}

function publicProjectResult({ ownerId: _ownerId, _count, recruitmentManuallyClosedAt, ...project }, owner, storage) {
  const withdrawn = owner?.status === "WITHDRAWN";
  return {
    ...projectResult(project),
    recruitmentClosedAt: project.recruitmentClosedAt ?? recruitmentManuallyClosedAt,
    owner: owner ? {
      userId: owner.id,
      nickname: withdrawn ? "탈퇴한 사용자" : owner.nickname,
      avatarUrl: !withdrawn && owner.profileImageKey ? storage.publicUrl(owner.profileImageKey) : null,
      ...(Object.hasOwn(owner, "bio") && { bio: withdrawn ? null : owner.bio }),
      ...(Object.hasOwn(owner, "externalAccounts") && {
        githubUrl: withdrawn ? null : featuredProfileGitHubUrl(owner),
        featuredRepositories: withdrawn ? [] : featuredProfileCards(owner),
      }),
      ...(Object.hasOwn(owner, "portfolioUrl") && {
        websiteUrl: withdrawn ? null : owner.portfolioUrl,
      }),
    } : null,
    likeCount: _count.likes,
  };
}

export async function listPublicProjects(prisma, query, storage, actorId) {
  const { q, techStackIds, sort = LATEST_SORT, limit = "20", cursor, recruitmentStatus } = query;
  if (q !== undefined && typeof q !== "string") invalidQuery();
  const search = q?.trim() ?? "";
  if (search.includes("\0") || [...search].length > 100 || (sort !== LATEST_SORT && sort !== LIKES_SORT) ||
      (recruitmentStatus !== undefined && recruitmentStatus !== "open" && recruitmentStatus !== "closed") ||
      typeof limit !== "string" || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) {
    invalidQuery();
  }
  const ids = techStackIds === undefined ? [] : [techStackIds].flat();
  if (ids.some((value) => typeof value !== "string")) invalidQuery();
  const selectedIds = [...new Set(ids.flatMap((value) => value.split(",")).map((id) => id.trim().toLowerCase()))];
  if (selectedIds.length > 10 || !selectedIds.every(isUuid)) invalidQuery();

  const keyword = search.replace(/[\\%_]/g, "\\$&");
  const matchKeyword = { contains: keyword, mode: "insensitive" };
  const after = parsePublicCursor(cursor, sort);
  const today = new Date(KOREA_DATE.format(new Date()));
  const pageSize = Number(limit);
  const take = pageSize + 1;
  const select = {
    ...PUBLIC_PROJECT_FIELDS,
    detailDescription: false,
    ...(actorId && {
      likes: { where: { userId: actorId }, select: { userId: true }, take: 1 },
      bookmarks: { where: { userId: actorId }, select: { userId: true }, take: 1 },
    }),
  };
  const projects = sort === LIKES_SORT
    ? await findProjectsByLikes(prisma, {
      keyword, selectedIds, status: recruitmentStatus, today, after, take, select,
    })
    : await prisma.project.findMany({
      where: {
        ...recruitmentFilter(recruitmentStatus, today),
        AND: [
          ...(keyword ? [{
            OR: [
              { title: matchKeyword },
              { projectTechStacks: { some: { techStack: {
                OR: [{ name: matchKeyword }, { searchKeywords: matchKeyword }],
              } } } },
            ],
          }] : []),
          ...selectedIds.map((techStackId) => ({ projectTechStacks: { some: { techStackId } } })),
          ...(after ? [{
            OR: [
              { createdAt: { lt: after.createdAt } },
              { createdAt: after.createdAt, id: { lt: after.projectId } },
            ],
          }] : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select,
    });
  const hasMore = projects.length > pageSize;
  const items = projects.slice(0, pageSize);
  const last = items.at(-1);
  const owners = items.length ? await prisma.user.findMany({
    where: { id: { in: [...new Set(items.map(({ ownerId }) => ownerId))] } },
    select: PUBLIC_OWNER_FIELDS,
  }) : [];
  const ownersById = new Map(owners.map((owner) => [owner.id, owner]));
  return {
    items: items.map(({ likes, bookmarks, ...project }) => ({
      ...publicProjectResult(project, ownersById.get(project.ownerId), storage),
      isLiked: Boolean(likes?.length),
      isBookmarked: Boolean(bookmarks?.length),
    })),
    nextCursor: hasMore
      ? Buffer.from(JSON.stringify({
        projectId: last.id,
        createdAt: last.createdAt,
        ...(sort === LIKES_SORT && { sort, likeCount: last._count.likes }),
      })).toString("base64url")
      : null,
  };
}

export async function getPublicProject(prisma, projectId, storage) {
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id },
      select: {
        ...PUBLIC_PROJECT_FIELDS,
        recruitmentTarget: true,
        _count: { select: { ...PUBLIC_PROJECT_FIELDS._count.select, projectMembers: true } },
      },
    });
    if (!project) fail("PROJECT_NOT_FOUND");
    const owner = await tx.user.findUnique({
      where: { id: project.ownerId },
      select: { ...PUBLIC_OWNER_FIELDS, bio: true, portfolioUrl: true, externalAccounts: featuredProfileSelect },
    });
    return { ...publicProjectResult(project, owner, storage), currentRecruitmentCount: project._count.projectMembers };
  }, { isolationLevel: "RepeatableRead" });
}

export async function getProjectOverview(prisma, actorId, projectId) {
  const userId = requireActor(actorId);
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  const project = await prisma.project.findUnique({
    where: { id: projectId.toLowerCase() },
    select: {
      ...OWNED_PROJECT_FIELDS,
      ownerId: true,
      projectMembers: { where: { userId }, select: { userId: true }, take: 1 },
      _count: { select: { projectMembers: true } },
    },
  });
  if (!project) fail("PROJECT_NOT_FOUND");
  const { ownerId, projectMembers, _count, ...fields } = project;
  const isOwner = ownerId === userId;
  if (!isOwner && !projectMembers.length) fail("FORBIDDEN");
  return { ...projectResult(fields), isOwner, memberCount: _count.projectMembers };
}

export async function listParticipatingProjects(prisma, actorId, { limit = "6", cursor, includeOwned, includeApproved }) {
  const userId = requireActor(actorId);
  if (typeof limit !== "string" || !/^\d{1,2}$/.test(limit) || Number(limit) < 1 || Number(limit) > 50) {
    fail("INVALID_LIMIT", "limit은 1 이상 50 이하의 정수여야 합니다.");
  }
  if (includeOwned !== undefined && includeOwned !== "true") fail("INVALID_PAGINATION");
  if (includeApproved !== undefined && includeApproved !== "true") fail("INVALID_PAGINATION");
  let after;
  if (cursor !== undefined) {
    try {
      if (typeof cursor !== "string" || cursor.length > 180 || !/^[\w-]+$/.test(cursor)) throw new Error();
      const bytes = Buffer.from(cursor, "base64url");
      const { joinedAt, projectId } = JSON.parse(bytes.toString("utf8"));
      const date = new Date(joinedAt);
      if (bytes.toString("base64url") !== cursor || !isUuid(projectId) || date.toISOString() !== joinedAt) throw new Error();
      after = { joinedAt: date, projectId };
    } catch {
      fail("INVALID_CURSOR", "유효하지 않은 커서입니다.");
    }
  }

  const size = Number(limit);
  const fields = {
    title: true, description: true, lifecycleStatus: true, recruitmentEndDate: true, recruitmentClosedAt: true,
    ...(includeApproved && { ownerId: true }),
  };
  const findMemberships = (db) => db.projectMember.findMany({
    where: {
      userId,
      ...(after && { OR: [
        { joinedAt: { lt: after.joinedAt } },
        { joinedAt: after.joinedAt, projectId: { lt: after.projectId } },
      ] }),
    },
    orderBy: [{ joinedAt: "desc" }, { projectId: "desc" }],
    take: size + 1,
    select: { projectId: true, joinedAt: true, project: { select: fields } },
  });

  const projects = includeOwned || includeApproved
    ? await prisma.$transaction(async (tx) => {
      const memberships = await findMemberships(tx);
      // Legacy owners without membership rows use project creation time for sorting.
      const owned = includeOwned ? await tx.project.findMany({
        where: {
          ownerId: userId,
          projectMembers: { none: { userId } },
          ...(after && { OR: [
            { createdAt: { lt: after.joinedAt } },
            { createdAt: after.joinedAt, id: { lt: after.projectId } },
          ] }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: size + 1,
        select: { ...fields, id: true, createdAt: true },
      }) : [];
      const approved = includeApproved ? await tx.application.findMany({
        where: {
          applicantId: userId, status: "approved",
          project: { projectMembers: { none: { userId } }, ...(includeOwned && { ownerId: { not: userId } }) },
          ...(after && { OR: [
            { updatedAt: { lt: after.joinedAt } },
            { updatedAt: after.joinedAt, projectId: { lt: after.projectId } },
          ] }),
        },
        orderBy: [{ updatedAt: "desc" }, { projectId: "desc" }], take: size + 1,
        select: { projectId: true, updatedAt: true, project: { select: fields } },
      }) : [];
      return [
        ...memberships,
        ...owned.map(({ id: projectId, createdAt: joinedAt, ...project }) => ({ projectId, joinedAt, project })),
        ...approved.map(({ updatedAt: joinedAt, ...application }) => ({ ...application, joinedAt, approvedOnly: true })),
      ].sort((a, b) => Number(b.joinedAt) - Number(a.joinedAt) || b.projectId.localeCompare(a.projectId));
    }, { isolationLevel: "RepeatableRead" })
    : await findMemberships(prisma);

  const page = projects.slice(0, size);
  const last = page.at(-1);
  return {
    items: page.map(({ projectId, approvedOnly, project: { recruitmentEndDate, ownerId, ...project } }) => ({
      projectId, ...project, recruitmentEndAt: recruitmentEndDate?.toISOString().slice(0, 10) ?? null,
      ...(includeApproved && { approvedOnly: Boolean(approvedOnly), isOwner: ownerId === userId }),
    })),
    nextCursor: projects.length > size
      ? Buffer.from(JSON.stringify({ projectId: last.projectId, joinedAt: last.joinedAt })).toString("base64url")
      : null,
  };
}

export async function listProjectMembers(prisma, actorId, projectId, query, storage) {
  const userId = requireActor(actorId);
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  const page = parsePageValue(query.page, 1);
  const size = parsePageValue(query.size, 20);
  const skip = (page - 1) * size;
  if (size > 100 || skip > 2_147_483_647) fail("INVALID_PAGINATION");

  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id },
      select: {
        ownerId: true,
        projectMembers: { where: { userId }, select: { userId: true }, take: 1 },
      },
    });
    if (!project) fail("PROJECT_NOT_FOUND");
    if (project.ownerId !== userId && !project.projectMembers.length) fail("FORBIDDEN");

    const where = { projectId: id };
    const members = await tx.projectMember.findMany({
      where,
      skip,
      take: size,
      orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
      select: {
        userId: true,
        joinedAt: true,
        user: {
          select: {
            nickname: true, profileImageKey: true, status: true, bio: true, portfolioUrl: true,
            externalAccounts: featuredProfileSelect,
          },
        },
      },
    });
    const total = await tx.projectMember.count({ where });

    return {
      items: members.map(({ userId: memberId, joinedAt, user }) => {
        const withdrawn = user.status === "WITHDRAWN";
        return {
          userId: memberId,
          nickname: withdrawn ? "탈퇴한 사용자" : user.nickname,
          profileImageUrl: !withdrawn && user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
          bio: withdrawn ? null : user.bio,
          websiteUrl: withdrawn ? null : user.portfolioUrl,
          role: memberId === project.ownerId ? "OWNER" : "MEMBER",
          ...(memberId === project.ownerId && !withdrawn && {
            githubUrl: featuredProfileGitHubUrl(user),
            featuredRepositories: featuredProfileCards(user),
          }),
          joinedAt,
        };
      }),
      page,
      size,
      total,
      totalPages: Math.ceil(total / size),
    };
  }, { isolationLevel: "RepeatableRead" });
}

// actorId must come from the caller's verified authentication context.
export async function listOwnedProjects(prisma, actorId, query = {}) {
  const ownerId = requireActor(actorId);
  const { sort = "createdAt_desc", status, projectId } = query;
  const page = parsePageValue(query.page, 1);
  const size = parsePageValue(query.size, 20);
  const skip = (page - 1) * size;
  if (size > 100 || skip > 2_147_483_647 || sort !== "createdAt_desc" ||
      (status !== undefined && !STATUSES.has(status)) ||
      (projectId !== undefined && !isUuid(projectId))) {
    fail("INVALID_PAGINATION");
  }

  const where = { ownerId, lifecycleStatus: status, id: projectId?.toLowerCase() };
  const [items, total] = await prisma.$transaction([
    prisma.project.findMany({
      where,
      skip,
      take: size,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { ...OWNED_PROJECT_FIELDS, _count: { select: { projectMembers: true } } },
    }),
    prisma.project.count({ where }),
  ], { isolationLevel: "RepeatableRead" });

  return {
    items: items.map(({ _count, ...project }) => ({
      ...projectResult(project),
      memberCount: _count.projectMembers,
    })),
    page,
    size,
    total,
    totalPages: Math.ceil(total / size),
  };
}

function parseOptionalDate(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    fail("INVALID_PROJECT_INPUT");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    fail("INVALID_PROJECT_INPUT");
  }
  return date;
}

function parseOptionalDetail(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim()) fail("INVALID_PROJECT_INPUT");
  return value.trim();
}

function parseCollaborationLinks(value) {
  const invalid = () => fail("INVALID_PROJECT_INPUT", "협업 링크의 이름과 HTTP(S) 주소를 확인해 주세요.");
  if (!Array.isArray(value) || value.length > 4) invalid();
  return value.map((link) => {
    if (!link || typeof link.title !== "string" || typeof link.url !== "string" ||
        Object.keys(link).length !== 2) invalid();

    const title = link.title.trim();
    const address = link.url.trim();
    const url = /^https?:\/\//i.test(address) && URL.parse(address);
    if (!title || title.includes("\0") || address.includes("\0") || !url ||
        !["https:", "http:"].includes(url.protocol) || url.username || url.password) invalid();
    return { title, url: address };
  });
}

function parseProjectChanges(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length) {
    fail("INVALID_PROJECT_INPUT");
  }

  const data = {};
  let techStackIds;
  for (const [field, value] of Object.entries(input)) {
    if (field === "techStackIds") {
      if (!Array.isArray(value) || value.length > 10 || !value.every(isUuid)) {
        fail("INVALID_TECH_STACK");
      }
      techStackIds = value.map((id) => id.toLowerCase());
      if (new Set(techStackIds).size !== techStackIds.length) fail("INVALID_TECH_STACK");
    } else if (field === "collaborationLinks") {
      data.collaborationLinks = parseCollaborationLinks(value);
    } else if (field === "recruitmentTarget") {
      if (value !== null && (!Number.isInteger(value) || value < 0 || value > 2_147_483_647)) {
        fail("INVALID_PROJECT_INPUT", "모집 예정 인원은 0 이상의 정수로 입력해 주세요.");
      }
      data.recruitmentTarget = value;
    } else if (Object.hasOwn(DATE_FIELDS, field)) {
      data[DATE_FIELDS[field]] = parseOptionalDate(value);
    } else if (field === "title" || field === "description") {
      const [min, max] = field === "title" ? [2, 100] : [10, 5000];
      const text = typeof value === "string" ? value.trim() : "";
      const length = [...text].length;
      if (length < min || length > max) fail("INVALID_PROJECT_INPUT");
      data[field] = text;
    } else if (["detailTitle", "detailDescription"].includes(field)) {
      data[field] = parseOptionalDetail(value);
    } else {
      fail("INVALID_PROJECT_INPUT");
    }
  }
  return { data, techStackIds };
}

function validateProjectPeriod(start, end) {
  if (start && end && start > end) {
    fail("INVALID_PROJECT_INPUT");
  }
}

async function techStackRows(tx, ids) {
  if (!ids.length) return [];
  const count = await tx.techStack.count({ where: { id: { in: ids } } });
  if (count !== ids.length) fail("INVALID_TECH_STACK");
  return ids.map((techStackId, displayOrder) => ({ techStackId, displayOrder }));
}

export async function createOwnedProject(prisma, actorId, input) {
  const ownerId = requireActor(actorId);
  const { data, techStackIds = [] } = parseProjectChanges(input);
  if (!data.title || !data.description) fail("INVALID_PROJECT_INPUT");
  if (typeof data.recruitmentTarget === "number" && data.recruitmentTarget < 2) {
    fail("INVALID_PROJECT_INPUT", "모집 예정 인원은 2명 이상의 정수로 입력해 주세요.");
  }
  validateProjectPeriod(data.projectStartDate, data.projectEndDate);

  return prisma.$transaction(async (tx) => {
    if (!tx.projectMember) throw new Error("The shared ProjectMember model is required");
    const actor = await tx.user.findUnique({ where: { id: ownerId }, select: { status: true } });
    if (actor?.status !== "ACTIVE") fail("UNAUTHENTICATED");
    const selections = await techStackRows(tx, techStackIds);
    const project = await tx.project.create({
      data: {
        ...data,
        ownerId,
        lifecycleStatus: "active",
        projectTechStacks: { create: selections },
      },
      select: OWNED_PROJECT_FIELDS,
    });
    // Membership is required even when the project has no selected technologies.
    await tx.projectMember.create({
      data: { projectId: project.id, userId: ownerId, joinedAt: project.createdAt },
    });
    return projectResult(project);
  }, { isolationLevel: "Serializable" });
}

export async function updateOwnedProject(prisma, actorId, projectId, input) {
  const ownerId = requireActor(actorId);
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  const closeRecruitment = input?.closeRecruitment === true;
  if (closeRecruitment && Object.keys(input).length !== 1) fail("INVALID_PROJECT_INPUT");
  const { data, techStackIds } = closeRecruitment ? { data: {} } : parseProjectChanges(input);

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.project.findUnique({
          where: { id },
          select: {
            ownerId: true, projectStartDate: true, projectEndDate: true,
            lifecycleStatus: true, recruitmentEndDate: true, recruitmentClosedAt: true, recruitmentTarget: true,
          },
        });
        if (!current) fail("PROJECT_NOT_FOUND");
        if (current.ownerId !== ownerId) fail("FORBIDDEN", "프로젝트를 관리할 권한이 없습니다.");

        const now = new Date();
        const today = new Date(KOREA_DATE.format(now));
        const recruitmentClosed = current.lifecycleStatus !== "active" || current.recruitmentClosedAt ||
          (current.recruitmentEndDate && current.recruitmentEndDate < today);

        if (closeRecruitment) {
          if (recruitmentClosed) {
            const project = await tx.project.findUnique({ where: { id }, select: OWNED_PROJECT_FIELDS });
            return projectResult(project);
          }
        }

        if (recruitmentClosed && data.recruitmentTarget !== undefined && data.recruitmentTarget !== current.recruitmentTarget) {
          throw new ApiError(409, "RECRUITMENT_CLOSED", "모집이 마감된 프로젝트는 모집 예정 인원을 수정할 수 없습니다.");
        }

        let capacityReached = false;
        if (typeof data.recruitmentTarget === "number" && data.recruitmentTarget !== current.recruitmentTarget) {
          const memberCount = await tx.projectMember.count({ where: { projectId: id } });
          if (data.recruitmentTarget < memberCount) {
            throw new ApiError(409, "RECRUITMENT_TARGET_BELOW_MEMBER_COUNT", "현재 참여 인원보다 모집인원은 적을 수 없습니다.");
          }
          capacityReached = data.recruitmentTarget === memberCount;
        }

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
          data: { ...data, ...((closeRecruitment || capacityReached) && { recruitmentClosedAt: now }), projectTechStacks },
          select: OWNED_PROJECT_FIELDS,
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
  if (!project) fail("PROJECT_NOT_FOUND");
  if (project.ownerId !== ownerId) fail("FORBIDDEN", "프로젝트를 관리할 권한이 없습니다.");
  fail(conflictCode);
}

export async function changeOwnedProjectStatus(prisma, actorId, projectId, input) {
  const ownerId = requireActor(actorId);
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  if (!input || Object.keys(input).length !== 1 || !STATUSES.has(input.lifecycleStatus)) {
    fail("INVALID_STATUS");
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
  if (!isUuid(projectId)) fail("INVALID_PROJECT_ID");
  const id = projectId.toLowerCase();
  let deleted;
  try {
    // Project-owned rows, including applications and memberships, must cascade through their foreign keys.
    deleted = await prisma.project.deleteMany({ where: { id, ownerId } });
  } catch (error) {
    if (error.code === "P2003") fail("DELETE_CONFLICT");
    throw error;
  }
  if (!deleted.count) await rejectUnchangedProject(prisma, id, ownerId, "DELETE_CONFLICT");
}
