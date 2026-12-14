import { runSerializable } from "../db/serializable.js";
import { ApiError } from "../errors.js";
import { isUuid } from "./service.js";

const koreaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const projectsFields = {
  id: true, ownerId: true, title: true, description: true, lifecycleStatus: true,
  projectStartDate: true, projectEndDate: true, collaborationLinks: true,
  weeklyGoals: true, goalsUpdatedAt: true, goalsUpdatedBy: true,
};
const memberFields = {
  userId: true, joinedAt: true,
  user: { select: { nickname: true, status: true, profileImageKey: true, bio: true, portfolioUrl: true } },
};

async function memberProject(db, actorId, projectId) {
  if (!isUuid(projectId)) throw ApiError.fromCode("INVALID_PROJECT_ID");
  const project = await db.project.findUnique({ where: { id: projectId }, select: {
    ...projectsFields, projectMembers: { where: { userId: actorId }, select: { userId: true }, take: 1 },
  } });
  if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
  if (project.ownerId !== actorId && !project.projectMembers.length) throw ApiError.fromCode("FORBIDDEN");
  return project;
}

function memberProfile(row, ownerId, storage) {
  const { user, userId, joinedAt } = row;
  const active = user.status === "ACTIVE";
  return {
    userId, joinedAt, role: userId === ownerId ? "OWNER" : "MEMBER",
    nickname: active ? user.nickname : "탈퇴한 사용자", bio: active ? user.bio : null,
    websiteUrl: active ? user.portfolioUrl : null,
    profileImageUrl: active && user.profileImageKey ? storage.publicUrl(user.profileImageKey) : null,
  };
}

function weekStart(now = new Date()) {
  const date = new Date(`${koreaDate.format(now)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function activitiesCursor(input) {
  if (input === undefined) return null;
  try {
    if (typeof input !== "string" || input.length > 160 || !/^[\w-]+$/.test(input)) throw new Error();
    const { id, at, type } = JSON.parse(Buffer.from(input, "base64url").toString());
    if (!isUuid(id) || new Date(at).toISOString() !== at || !["goal", "application"].includes(type)) throw new Error();
    return { id, at: new Date(at), type };
  } catch {
    throw ApiError.fromCode("INVALID_CURSOR", "유효하지 않은 활동 목록 커서입니다.");
  }
}

function latestGoal(project) {
  return project.goalsUpdatedAt && { id: project.id, at: project.goalsUpdatedAt, type: "goal" };
}

async function projectActivities(db, project, limit, type, before) {
  const goal = latestGoal(project);
  const noApplicationFilter = type === undefined || type === "application";
  const applications = noApplicationFilter ? await db.application.findMany({
    where: { projectId: project.id, ...(before && { OR: [
      { updatedAt: { lt: before.at } },
      { updatedAt: before.at, ...(before.type === "application" && { id: { lt: before.id } }) },
    ] }) },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: limit + 1,
    select: { id: true, status: true, updatedAt: true },
  }) : [];
  const rows = applications.map(({ id, status, updatedAt: at }) => ({ id, status, at, type: "application" }));
  if (type !== "application" && goal && (!before || goal.at < before.at)) rows.push(goal);
  rows.sort((first, second) => Number(second.at) - Number(first.at) ||
    second.type.localeCompare(first.type) || second.id.localeCompare(first.id));
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = rows.length > limit ? Buffer.from(JSON.stringify(last)).toString("base64url") : null;
  return { items, nextCursor };
}

export function getProjectDashboard(db, actorId, projectId, storage) {
  return db.$transaction(async tx => {
    const project = await memberProject(tx, actorId, projectId);
    const since = weekStart();
    const [activity, members, memberCount] = await Promise.all([
      projectActivities(tx, project, 5),
      tx.projectMember.findMany({ where: { projectId: project.id }, orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
        take: 20, select: memberFields }),
      tx.projectMember.count({ where: { projectId: project.id } }),
    ]);
    return {
      project: { id: project.id, title: project.title, description: project.description, lifecycleStatus: project.lifecycleStatus,
        projectStartAt: project.projectStartDate?.toISOString().slice(0, 10) ?? null,
        projectEndAt: project.projectEndDate?.toISOString().slice(0, 10) ?? null,
        collaborationLinks: project.collaborationLinks.map(({ title, name, url }) => ({ title: title ?? name, url })) },
      weeklyGoal: project.weeklyGoals?.weekStartDate === since ? project.weeklyGoals : { weekStartDate: since, items: [] },
      latestActivity: activity.items, members: members.map(row => memberProfile(row, project.ownerId, storage)),
      meta: { isOwner: project.ownerId === actorId, memberCount, nextActivityCursor: activity.nextCursor },
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function listProjectActivities(db, actorId, projectId, { limit = "10", type, cursor }) {
  if (typeof limit !== "string" || !/^\d{1,2}$/.test(limit) || Number(limit) < 1 || Number(limit) > 50) {
    throw ApiError.fromCode("INVALID_LIMIT", "활동 조회 개수를 확인해 주세요.");
  }
  if (type !== undefined && !["application", "goal"].includes(type)) {
    throw ApiError.fromCode("INVALID_INPUT", "활동 유형을 확인해 주세요.");
  }
  const before = activitiesCursor(cursor);
  return db.$transaction(async tx => {
    const project = await memberProject(tx, actorId, projectId);
    return projectActivities(tx, project, Number(limit), type, before);
  }, { isolationLevel: "RepeatableRead" });
}

export function getProjectMemberDetail(db, actorId, projectId, userId, { include }, storage) {
  if (include !== undefined && include !== "latestActivity") throw ApiError.fromCode("INVALID_INPUT", "팀원 조회 조건을 확인해 주세요.");
  if (!isUuid(userId)) throw new ApiError(404, "PROJECT_MEMBER_NOT_FOUND", "프로젝트 멤버를 찾을 수 없습니다.");
  return db.$transaction(async tx => {
    const project = await memberProject(tx, actorId, projectId);
    const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId } }, select: memberFields });
    if (!member) throw new ApiError(404, "PROJECT_MEMBER_NOT_FOUND", "프로젝트 멤버를 찾을 수 없습니다.");
    return { projectId: project.id, ...memberProfile(member, project.ownerId, storage),
      ...(include && { latestActivity: project.goalsUpdatedBy === member.userId ? latestGoal(project) : null }) };
  }, { isolationLevel: "RepeatableRead" });
}

export function saveWeeklyGoals(db, actorId, projectId, input) {
  if (!Array.isArray(input?.items) || input.items.some(item => typeof item !== "string" || !item.trim())) {
    throw ApiError.fromCode("INVALID_INPUT", "주간 목표를 확인해 주세요.");
  }
  const items = input.items.map(item => item.trim());
  return runSerializable(db, async tx => {
    const project = await memberProject(tx, actorId, projectId);
    if (project.ownerId !== actorId) throw ApiError.fromCode("FORBIDDEN");
    const now = new Date();
    const weeklyGoals = { weekStartDate: weekStart(now), items };
    const current = project.weeklyGoals?.weekStartDate === weeklyGoals.weekStartDate ? project.weeklyGoals.items : [];
    if (JSON.stringify(current) !== JSON.stringify(items)) {
      await tx.project.update({ where: { id: project.id }, data: { weeklyGoals, goalsUpdatedAt: now, goalsUpdatedBy: actorId } });
    }
    return weeklyGoals;
  });
}
