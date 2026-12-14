import { runSerializable } from "../../db/serializable.js";
import { ApiError } from "../../errors.js";
import { isUuid } from "../../projects/service.js";
import { notifyApplicationEvent } from "../notifications/application-events.js";
import { applicationConsentConfiguration } from "./config.js";

const statusValues = ["pending", "approved", "rejected", "cancelled"];
const applicationNotFound = () => new ApiError(404, "APPLICATION_NOT_FOUND", "지원을 찾을 수 없습니다.");
const alreadyHandled = () => new ApiError(409, "APPLICATION_ALREADY_HANDLED", "이미 처리된 지원입니다.");

function requireOpenProject(project) {
  if (project.lifecycleStatus !== "active") {
    throw new ApiError(409, "APPLICATION_CLOSED", "종료된 프로젝트의 지원은 처리할 수 없습니다.");
  }
}

async function getProject(db, projectId, ownerId) {
  if (!isUuid(projectId)) throw ApiError.fromCode("INVALID_PROJECT_ID");
  const project = await db.project.findUnique({ where: { id: projectId }, select: {
    id: true, ownerId: true, title: true, lifecycleStatus: true, recruitmentTarget: true,
    recruitmentClosedAt: true, recruitmentManuallyClosedAt: true,
  } });
  if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
  if (ownerId && ownerId !== project.ownerId) throw ApiError.fromCode("FORBIDDEN");
  return project;
}

async function getApplication(db, projectId, id) {
  if (!isUuid(id)) throw applicationNotFound();
  const application = await db.application.findFirst({ where: { id, projectId } });
  if (!application) throw applicationNotFound();
  return application;
}

function pagination({ page = "1", size = "20" }) {
  if (typeof page !== "string" || !/^\d{1,6}$/.test(page) || Number(page) < 1 ||
      typeof size !== "string" || !/^\d{1,3}$/.test(size) || Number(size) < 1 || Number(size) > 100) {
    throw ApiError.fromCode("INVALID_PAGINATION");
  }
  return { page: Number(page), size: Number(size) };
}

const applicantFields = { id: true, nickname: true, status: true, bio: true, portfolioUrl: true, profileImageKey: true,
  techStackIds: true, externalAccounts: { where: { provider: "GITHUB", status: "CONNECTED" }, take: 1,
    select: { githubRepositories: { where: { unavailableAt: null }, orderBy: { position: "asc" },
      select: { name: true, url: true, description: true, language: true } } } } };
function applicantProfile(user, storage, techStacks = []) {
  const active = user.status === "ACTIVE";
  return {
    userId: user.id, nickname: active ? user.nickname : "탈퇴한 사용자",
    bio: active ? user.bio : null, websiteUrl: active ? user.portfolioUrl : null,
    profileImageUrl: active && user.profileImageKey ? storage?.publicUrl(user.profileImageKey) : null,
    techStacks: active ? techStacks : [],
    techStackIds: active && Array.isArray(user.techStackIds) ? user.techStackIds : [],
    githubProjects: active ? user.externalAccounts?.[0]?.githubRepositories ?? [] : [],
  };
}

export async function applicationState(db, actorId, projectId, policy) {
  const project = await getProject(db, projectId);
  const [application, member] = await Promise.all([
    db.application.findUnique({ where: { projectId_applicantId: { projectId: project.id, applicantId: actorId } },
      select: { id: true, status: true } }),
    db.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: actorId } },
      select: { userId: true } }),
  ]);
  const consent = policy?.consent ?? applicationConsentConfiguration();
  return { application, isMember: Boolean(member), consentText: consent?.text && consent?.version ? consent.text : null };
}

export async function applicationDetail(db, actorId, projectId, id) {
  const project = await getProject(db, projectId);
  const application = await getApplication(db, project.id, id);
  if (application.applicantId !== actorId && project.ownerId !== actorId) throw ApiError.fromCode("FORBIDDEN");
  return application;
}

export async function listOwnApplications(db, actorId, query) {
  const { page, size } = pagination(query);
  const statuses = query.status === undefined ? statusValues : [query.status].flat();
  if (!statuses.length || statuses.some(status => !statusValues.includes(status))) {
    throw ApiError.fromCode("INVALID_STATUS");
  }
  const where = { applicantId: actorId, status: { in: statuses } };
  const [rows, total] = await db.$transaction([
    db.application.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * size, take: size,
      select: { id: true, projectId: true, status: true, project: { select: {
        title: true, description: true, lifecycleStatus: true, recruitmentEndDate: true,
        recruitmentClosedAt: true, recruitmentManuallyClosedAt: true,
      } } } }),
    db.application.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
  const items = rows.map(({ project, ...application }) => ({
    ...application, title: project.title, description: project.description, lifecycleStatus: project.lifecycleStatus,
    recruitmentEndAt: project.recruitmentEndDate?.toISOString().slice(0, 10) ?? null,
    recruitmentClosedAt: project.recruitmentClosedAt ?? project.recruitmentManuallyClosedAt,
  }));
  return { items, total, page, size };
}

export async function listApplicants(db, actorId, projectId, query, storage) {
  const { page, size } = pagination(query);
  const { status = "all", q = "" } = query;
  if (!["all", "member", "pending", "rejected", "removed"].includes(status)) throw ApiError.fromCode("INVALID_STATUS");
  if (typeof q !== "string" || q.length > 100) throw ApiError.fromCode("INVALID_SEARCH_QUERY");
  return db.$transaction(async tx => {
    const project = await getProject(tx, projectId, actorId);
    const projectWhere = { projectId: project.id };
    const nickname = q.trim() ? { nickname: { contains: q.trim(), mode: "insensitive" } } : {};
    const memberWhere = { ...projectWhere, userId: { not: actorId }, user: { status: "ACTIVE", ...nickname } };
    const applicationWhere = { ...projectWhere, applicantId: { not: actorId }, applicant: nickname,
      status: { in: status === "all" ? ["pending", "rejected"] : [status] } };
    const removalWhere = { ...projectWhere, user: nickname };
    const sort = query.sort ?? "newest";
    if (!["newest", "oldest"].includes(sort)) throw ApiError.fromCode("INVALID_SORT");
    const direction = sort === "oldest" ? "asc" : "desc";
    const now = Date.now();
    const recentStart = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const previousStart = new Date(now - 14 * 24 * 60 * 60 * 1000);
    const [allMemberCount, pendingCount, rejectedCount, removalCount, recentApplicationCount, previousApplicationCount] = await Promise.all([
      tx.projectMember.count({ where: memberWhere }),
      tx.application.count({ where: { ...projectWhere, applicantId: { not: actorId }, applicant: nickname, status: "pending" } }),
      tx.application.count({ where: { ...projectWhere, applicantId: { not: actorId }, applicant: nickname, status: "rejected" } }),
      status === "removed" ? tx.projectMemberRemoval.count({ where: removalWhere }) : 0,
      tx.application.count({ where: { ...projectWhere, applicantId: { not: actorId }, applicant: nickname,
        createdAt: { gte: recentStart }, status: { in: ["pending", "approved", "rejected"] } } }),
      tx.application.count({ where: { ...projectWhere, applicantId: { not: actorId }, applicant: nickname,
        createdAt: { gte: previousStart, lt: recentStart }, status: { in: ["pending", "approved", "rejected"] } } }),
    ]);
    const memberCount = ["all", "member"].includes(status) ? allMemberCount : 0;
    const applicationCount = status === "all" ? pendingCount + rejectedCount
      : status === "pending" ? pendingCount : status === "rejected" ? rejectedCount : 0;
    const counts = { all: allMemberCount + pendingCount + rejectedCount, member: allMemberCount,
      pending: pendingCount, rejected: rejectedCount, weeklyChange: recentApplicationCount - previousApplicationCount };
    const items = [];
    let skip = (page - 1) * size;
    if (skip < memberCount) {
      const members = await tx.projectMember.findMany({ where: memberWhere, skip, take: size,
        orderBy: [{ joinedAt: direction }, { userId: direction }], include: { user: { select: {
          ...applicantFields, applicationsSubmitted: { where: projectWhere, take: 1,
            select: { id: true, ownerParticipantId: true, status: true, comment: true, createdAt: true } },
        } } } });
      items.push(...members.map(({ user, joinedAt }) => ({
        id: user.id, status: "member", comment: user.applicationsSubmitted[0]?.comment ?? "",
        createdAt: user.applicationsSubmitted[0]?.createdAt ?? joinedAt,
        applicant: applicantProfile(user, storage, []),
        applicationId: user.applicationsSubmitted[0]?.ownerParticipantId === actorId &&
          user.applicationsSubmitted[0]?.status === "approved" ? user.applicationsSubmitted[0].id : null,
      })));
    }
    skip = Math.max(0, skip - memberCount);
    if (items.length < size && skip < applicationCount) {
      const applications = await tx.application.findMany({ where: applicationWhere, skip, take: size - items.length,
        orderBy: [{ createdAt: direction }, { id: direction }], include: { applicant: { select: applicantFields } } });
      items.push(...applications.map(application => ({
        id: application.id, status: application.status, comment: application.comment, createdAt: application.createdAt,
        applicant: applicantProfile(application.applicant, storage, []),
        applicationId: application.ownerParticipantId === actorId && ["pending", "rejected"].includes(application.status)
          ? application.id : null,
      })));
    }
    skip = Math.max(0, skip - applicationCount);
    if (items.length < size && skip < removalCount) {
      const removals = await tx.projectMemberRemoval.findMany({ where: removalWhere, skip, take: size - items.length,
        orderBy: [{ removedAt: "desc" }, { id: "desc" }], include: { user: { select: applicantFields } } });
      items.push(...removals.map(({ id, user, removedAt }) => ({
        id, status: "removed", createdAt: removedAt, applicant: applicantProfile(user, storage),
      })));
    }
    const techStackIds = [...new Set(items.flatMap(item => item.applicant.techStackIds))];
    if (techStackIds.length) {
      const stacks = await tx.techStack.findMany({ where: { id: { in: techStackIds } }, select: { id: true, name: true } });
      const names = new Map(stacks.map(stack => [stack.id, stack.name]));
      for (const item of items) item.applicant.techStacks = item.applicant.techStackIds.map(id => names.get(id)).filter(Boolean);
    }
    for (const item of items) delete item.applicant.techStackIds;
    return { items, total: memberCount + applicationCount + removalCount, counts, page, size };
  }, { isolationLevel: "RepeatableRead" });
}

export async function listPendingApplicationIds(db, actorId, projectId) {
  return db.$transaction(async tx => {
    const project = await getProject(tx, projectId, actorId);
    const rows = await tx.application.findMany({ where: { projectId: project.id, status: "pending" }, select: { id: true } });
    return { applicationIds: rows.map(({ id }) => id) };
  }, { isolationLevel: "RepeatableRead" });
}

export function decideApplication(db, actorId, projectId, id, input) {
  if (!["ACCEPTED", "REJECTED"].includes(input?.status)) throw ApiError.fromCode("INVALID_STATUS");
  return runSerializable(db, async tx => {
    const project = await getProject(tx, projectId, actorId);
    requireOpenProject(project);
    const application = await getApplication(tx, project.id, id);
    if (application.status !== "pending") throw alreadyHandled();
    const status = input.status === "ACCEPTED" ? "approved" : "rejected";
    const now = new Date();
    if (status === "approved") {
      const actor = await tx.user.findUnique({ where: { id: application.applicantId }, select: { status: true } });
      const where = { projectId: project.id, userId: application.applicantId };
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: where } });
      if (actor?.status !== "ACTIVE") {
        throw new ApiError(409, "APPLICATION_CLOSED", "현재 이 지원자를 멤버로 승인할 수 없습니다.");
      }
      if (!member) {
        const target = project.recruitmentTarget;
        const memberCount = target === null ? null : await tx.projectMember.count({ where: { projectId: project.id } });
        if (memberCount !== null && memberCount >= target) {
          throw new ApiError(409, "APPLICATION_CLOSED", "현재 이 지원자를 멤버로 승인할 수 없습니다.");
        }
        await tx.projectMember.create({ data: { ...where, joinedAt: now } });
        if (memberCount !== null && memberCount + 1 === target &&
            !project.recruitmentClosedAt && !project.recruitmentManuallyClosedAt) {
          await tx.project.update({ where: { id: project.id }, data: { recruitmentClosedAt: now } });
        }
      }
    }
    const updated = await tx.application.update({ where: { id: application.id }, data: { status, handledById: actorId, handledAt: now } });
    await notifyApplicationEvent(tx, updated, project, actorId, status, now);
    return updated;
  });
}

export function cancelApplication(db, actorId, projectId, id) {
  return runSerializable(db, async tx => {
    const project = await getProject(tx, projectId);
    const application = await getApplication(tx, project.id, id);
    if (application.applicantId !== actorId) throw ApiError.fromCode("FORBIDDEN");
    if (application.status !== "pending") throw alreadyHandled();
    const updated = await tx.application.update({ where: { id: application.id }, data: { status: "cancelled" } });
    await notifyApplicationEvent(tx, updated, project, actorId, "cancelled", new Date());
    return updated;
  });
}

export function bulkRejectApplications(db, actorId, projectId, input) {
  const ids = input?.applicationIds;
  if (!Array.isArray(ids) || !ids.length || !ids.every(isUuid)) {
    throw ApiError.fromCode("INVALID_INPUT", "거절할 지원 목록을 확인해 주세요.");
  }
  const applicationIds = [...new Set(ids.map(id => id.toLowerCase()))];
  return runSerializable(db, async tx => {
    const project = await getProject(tx, projectId, actorId);
    requireOpenProject(project);
    const rows = await tx.application.findMany({ where: { projectId: project.id, id: { in: applicationIds } } });
    if (rows.length !== applicationIds.length) throw applicationNotFound();
    const pending = rows.filter(({ status }) => status === "pending");
    const now = new Date();
    await tx.application.updateMany({ where: { id: { in: pending.map(({ id }) => id) }, status: "pending" },
      data: { status: "rejected", handledById: actorId, handledAt: now } });
    for (const application of pending) await notifyApplicationEvent(tx, application, project, actorId, "rejected", now);
    return { rejectedCount: pending.length, skippedApplicationIds: rows.filter(({ status }) => status !== "pending").map(({ id }) => id) };
  });
}
