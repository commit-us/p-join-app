import { runSerializable } from "../../db/serializable.js";
import { ApiError } from "../../errors.js";
import { isUuid } from "../../projects/service.js";
import { applicationConsentConfiguration } from "./config.js";

const unavailable = () => ApiError.fromCode("SERVICE_UNAVAILABLE", "지원 생성 정책 또는 저장소가 준비되지 않았습니다.");
const invalid = () => ApiError.fromCode("INVALID_INPUT", "지원 내용과 개인정보 동의 입력을 확인해 주세요.");
const koreaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });

// Policy is a server-side dependency, never request data. Membership capacity
// semantics remain project-owned; no default adapter invents those rules.
export async function createApplication(db, actorId, projectId, input, policy, { now = () => new Date() } = {}) {
  if (!isUuid(actorId)) throw ApiError.fromCode("UNAUTHENTICATED");
  if (!isUuid(projectId)) throw ApiError.fromCode("INVALID_PROJECT_ID");
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !["comment", "privacyConsent"].includes(key)) ||
      typeof input.comment !== "string" || !input.comment.trim() || input.privacyConsent !== true) throw invalid();
  const consent = policy?.consent ?? applicationConsentConfiguration();
  if (typeof consent?.text !== "string" || !consent.text.trim() ||
      typeof consent?.version !== "string" || !consent.version.trim() ||
      typeof policy?.readRecruitmentState !== "function") {
    throw unavailable();
  }
  try {
    return await runSerializable(db, async (tx) => {
      if (typeof tx.application?.create !== "function") throw new Error("Application Prisma delegate is unavailable; regenerate the client");
      const project = await tx.project.findUnique({ where: { id: projectId.toLowerCase() },
        select: { id: true, ownerId: true, title: true, lifecycleStatus: true, recruitmentEndDate: true,
          recruitmentTarget: true, recruitmentClosedAt: true, recruitmentManuallyClosedAt: true } });
      if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
      const end = project.recruitmentEndDate;
      const submittedAt = now();
      if (!(submittedAt instanceof Date) || !Number.isFinite(submittedAt.getTime())) throw unavailable();
      if (project.ownerId === actorId.toLowerCase()) {
        throw new ApiError(409, "APPLICATION_CLOSED", "내 프로젝트에는 지원할 수 없습니다.");
      }
      if (project.lifecycleStatus !== "active" || (end && end.toISOString().slice(0, 10) < koreaDate.format(submittedAt))) {
        throw new ApiError(409, "APPLICATION_CLOSED", "지원할 수 없는 모집 상태입니다.");
      }
      // The project-owned adapter must use this same transaction and report both
      // facts explicitly. Pending applications must never count as confirmed members.
      const state = await policy.readRecruitmentState(tx, project, actorId.toLowerCase());
      if (typeof state?.manuallyClosed !== "boolean" || typeof state?.capacityReached !== "boolean") throw unavailable();
      if (state.manuallyClosed || state.capacityReached || state.alreadyMember) {
        throw new ApiError(409, "APPLICATION_CLOSED", "지원할 수 없는 모집 상태입니다.");
      }
      const application = await tx.application.create({ data: {
        projectId: project.id, applicantId: actorId.toLowerCase(), ownerParticipantId: project.ownerId,
        comment: input.comment.trim(), privacyConsentAt: submittedAt,
        privacyConsentVersion: consent.version,
      } });
      await policy.notify?.(tx, application, project, actorId.toLowerCase(), "received", submittedAt);
      return application;
    });
  } catch (error) {
    const constraint = error.meta?.driverAdapterError?.cause?.constraint;
    const target = constraint?.index ?? constraint?.fields ?? error.meta?.target ?? error.constraint;
    if (["P2002", "23505"].includes(error.code) && (Array.isArray(target)
      ? target.length === 2 && (target.includes("project_id") || target.includes("projectId")) &&
        (target.includes("applicant_id") || target.includes("applicantId"))
      : target === "applications_project_id_applicant_id_key")) {
      throw new ApiError(409, "DUPLICATE_APPLICATION", "이미 지원한 프로젝트입니다.");
    }
    throw error;
  }
}
