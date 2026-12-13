import { runSerializable } from "../../db/serializable.js";
import { ApiError } from "../../errors.js";
import { isUuid } from "../../projects/service.js";
import { applicationConsentConfiguration } from "./config.js";

const unavailable = () => ApiError.fromCode("SERVICE_UNAVAILABLE", "지원 생성 정책 또는 저장소가 준비되지 않았습니다.");
const invalid = () => ApiError.fromCode("INVALID_INPUT", "지원 내용과 개인정보 동의 입력을 확인해 주세요.");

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
        select: { id: true, ownerId: true, lifecycleStatus: true, recruitmentEndDate: true, recruitmentTarget: true, recruitmentManuallyClosedAt: true } });
      if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
      // Prisma DATE is represented at UTC midnight; preserve its calendar date.
      // The next UTC midnight minus 9 hours is the next midnight in Korea.
      const end = project.recruitmentEndDate;
      // The specification requires recruitment_start_date, not project_start_date.
      // That column is absent in the current schema: do not substitute another date.
      if (!("recruitmentStartDate" in project)) {
        throw ApiError.fromCode("SERVICE_UNAVAILABLE", "모집 시작일 스키마·조회 계약이 준비되지 않았습니다.");
      }
      const start = project.recruitmentStartDate;
      if (start === null || end === null) throw new ApiError(409, "APPLICATION_CLOSED", "모집 기간이 설정되지 않았습니다.");
      if (!(start instanceof Date) || !Number.isFinite(start.getTime())) throw new Error("Invalid recruitment start date");
      const opensAt = Date.parse(`${start.toISOString().slice(0, 10)}T00:00:00.000Z`) - 9 * 60 * 60 * 1000;
      const hasEnd = end !== null && end !== undefined;
      if (hasEnd && (!(end instanceof Date) || !Number.isFinite(end.getTime()))) throw unavailable();
      const expiresAt = hasEnd ? Date.parse(`${end.toISOString().slice(0, 10)}T00:00:00.000Z`) + 15 * 60 * 60 * 1000 : Infinity;
      if (project.lifecycleStatus !== "active" || now().getTime() < opensAt || now().getTime() >= expiresAt) {
        throw new ApiError(409, "APPLICATION_CLOSED", "지원할 수 없는 모집 상태입니다.");
      }
      // The project-owned adapter must use this same transaction and report both
      // facts explicitly. Pending applications must never count as confirmed members.
      const state = await policy.readRecruitmentState(tx, project);
      if (typeof state?.manuallyClosed !== "boolean" || typeof state?.capacityReached !== "boolean") throw unavailable();
      if (state.manuallyClosed || state.capacityReached) {
        throw new ApiError(409, "APPLICATION_CLOSED", "지원할 수 없는 모집 상태입니다.");
      }
      const consentAt = now();
      if (!(consentAt instanceof Date) || !Number.isFinite(consentAt.getTime())) throw unavailable();
      return tx.application.create({ data: {
        projectId: project.id, applicantId: actorId.toLowerCase(), ownerParticipantId: project.ownerId,
        comment: input.comment, privacyConsentAt: consentAt,
        privacyConsentVersion: consent.version,
        // Application's database default supplies pending; caller cannot set status.
      } });
    });
  } catch (error) {
    const target = error.meta?.target;
    if (error.code === "P2002" && (Array.isArray(target)
      ? target.length === 2 && target.includes("project_id") && target.includes("applicant_id")
      : target === "applications_project_id_applicant_id_key")) {
      throw new ApiError(409, "DUPLICATE_APPLICATION", "이미 지원한 프로젝트입니다.");
    }
    throw error;
  }
}
