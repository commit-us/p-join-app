"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { meBookmarksQueryKey } from "../../lib/api/bookmark-cache";
import { meApplicationsQueryKey, meParticipatingProjectsQueryKey, PROJECT_LIST_QUERY_KEY } from "../../lib/api/project-list-query-keys";
import { useDiscardNavigation } from "../../lib/use-discard-navigation";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import Dialog from "../../components/overlay/Dialog";
import { ApiPageErrorState } from "../../components/page-error-state";
import { useToast } from "../../components/toast/ToastProvider";
import ProjectDescription from "../projects/ProjectDescription";
import CollaborationSpace, { MAX_COLLABORATION_LINKS, validCollaborationUrl } from "./CollaborationSpace";
import ProjectLayout from "./ProjectLayout";
import TechStackPicker from "./TechStackPicker";
import { applicantsPath, deleteProject, MY_PROJECTS_PATH, myProjectPath, saveProject } from "./project-api";
import styles from "./project-management.module.css";

const seoulDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const PROJECT_DATE_FIELDS = ["recruitmentEndAt", "projectStartAt", "projectEndAt"];
const filledLinks = (links = []) => links.filter(({ title, url }) => title.trim() || url.trim());

function editorValues(project) {
  return {
    title: project?.title ?? "",
    description: project?.detailDescription ?? project?.description ?? "",
    collaborationLinks: project?.collaborationLinks ?? [],
    recruitmentTarget: project?.recruitmentTarget?.toString() ?? "",
    recruitmentEndAt: project?.recruitmentEndAt ?? "",
    projectStartAt: project?.projectStartAt ?? "",
    projectEndAt: project?.projectEndAt ?? "",
    techStacks: (project?.techStacks ?? []).map(({ techStackId, name }) => ({ techStackId, name })),
  };
}

function canStoreDraftUrl(address) {
  if (address === "") return true;
  if (typeof address !== "string" || !validCollaborationUrl(address.trim())) return false;
  const { hostname, pathname, search, hash } = new URL(address.trim());
  // Invite links and URLs carrying credentials or tokens are kept out of storage.
  return !search && !hash && !hostname.endsWith("discord.gg") && !hostname.endsWith("open.kakao.com") &&
    !/\/(?:invite|join|token|share)(?:\/|$)/i.test(pathname);
}

function isDraftLinkList(links) {
  return Array.isArray(links) && links.length <= MAX_COLLABORATION_LINKS &&
    links.every((link) => typeof link?.title === "string" && (link.url === null || canStoreDraftUrl(link.url)));
}

function readDraft(key, initial) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key));
    if (saved && typeof saved.title === "string" && typeof saved.description === "string" &&
        Array.isArray(saved.techStacks) &&
        saved.techStacks.length <= 10 && saved.techStacks.every((stack) =>
          typeof stack?.techStackId === "string" && typeof stack.name === "string")) {
      const restored = { ...initial, title: saved.title, description: saved.description, techStacks: saved.techStacks };
      for (const field of ["recruitmentTarget", ...PROJECT_DATE_FIELDS]) {
        if (typeof saved[field] === "string") restored[field] = saved[field];
      }
      if (isDraftLinkList(saved.collaborationLinks)) {
        restored.collaborationLinks = saved.collaborationLinks.map(({ title, url }, index) => ({
          title,
          url: url ?? (initial.collaborationLinks[index]?.title === title ? initial.collaborationLinks[index].url : ""),
        }));
      }
      return restored;
    }
  } catch {
    // Editing remains available when session storage is blocked.
  }
  return initial;
}

function writeDraft(key, values) {
  try {
    if (values) {
      const { title, description, techStacks, recruitmentTarget, recruitmentEndAt, projectStartAt, projectEndAt } = values;
      const { collaborationLinks } = values;
      window.sessionStorage.setItem(key, JSON.stringify({
        title, description, techStacks, recruitmentTarget, recruitmentEndAt, projectStartAt, projectEndAt,
        collaborationLinks: collaborationLinks.map(({ title, url }) => ({
          title,
          url: canStoreDraftUrl(url) ? url : null,
        })),
      }));
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // A storage restriction should not prevent saving a project.
  }
}

function inputErrors(values, baseline) {
  const errors = {};
  const titleLength = [...values.title.trim()].length;
  const descriptionLength = [...values.description.trim()].length;
  if (values.title !== baseline?.title && (titleLength < 2 || titleLength > 100)) errors.title = "프로젝트 제목은 2~100자로 입력해 주세요.";
  if (values.description !== baseline?.description && (descriptionLength < 10 || descriptionLength > 5000)) {
    errors.description = "상세 설명은 10~5,000자로 입력해 주세요.";
  }
  const target = values.recruitmentTarget.trim();
  if (target && values.recruitmentTarget !== baseline?.recruitmentTarget &&
      (!/^\d+$/.test(target) || Number(target) < 2 || Number(target) > 2_147_483_647)) {
    errors.recruitmentTarget = "모집 예정 인원은 2명 이상의 정수로 입력해 주세요.";
  }
  if (JSON.stringify(filledLinks(values.collaborationLinks)) !== JSON.stringify(filledLinks(baseline?.collaborationLinks)) &&
      (filledLinks(values.collaborationLinks).length > MAX_COLLABORATION_LINKS || filledLinks(values.collaborationLinks).some(({ title, url }) =>
        !title.trim() || title.includes("\0") || !validCollaborationUrl(url.trim())))) {
    errors.collaborationLinks = "모든 협업 링크의 이름과 주소를 입력해 주세요.";
  }
  if ((values.projectStartAt !== baseline?.projectStartAt || values.projectEndAt !== baseline?.projectEndAt) &&
      values.projectStartAt && values.projectEndAt && values.projectStartAt > values.projectEndAt) {
    errors.projectEndAt = "프로젝트 마감일은 시작일보다 빠를 수 없습니다.";
  }
  return errors;
}

function ProjectDateInput({ field, label, caption, value, error, disabled, onChange }) {
  return (
    <label className={styles.dateField}>
      <span>{caption}</span>
      <span className={styles.date}>
        <input
          type="date"
          name={field}
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "project-period-error" : undefined}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(field, event.target.value)}
        />
      </span>
    </label>
  );
}

function ProjectPeriods({
  projectId, values, error, pending, update, recruitmentTarget, onCloseRecruitment, recruitmentClosed, recruitmentClosedAt,
}) {
  const today = seoulDate.format(new Date());
  return (
    <section className={`${styles.panel} ${styles.recruitmentSettings}`} id="recruitment" aria-labelledby="project-recruitment-heading">
      <div className={styles.field}>
        <h2 id="project-recruitment-heading">모집 기간</h2>
        <div className={styles.dateRow}>
          <label className={styles.dateField}>
            <span>시작일</span>
            <input
              className={`${styles.control} ${styles.fixedDate}`}
              aria-label="모집 시작일"
              value={`${today.replaceAll("-", ". ")}. (오늘)`}
              disabled
              readOnly
            />
          </label>
          <ProjectDateInput
            field="recruitmentEndAt"
            label="모집 마감일"
            caption="마감일"
            value={values.recruitmentEndAt}
            disabled={pending}
            onChange={update}
          />
        </div>
        {recruitmentClosedAt && (
          <p className={styles.muted}>
            실제 마감일 {seoulDate.format(new Date(recruitmentClosedAt)).replaceAll("-", ". ")}.
          </p>
        )}
        {!projectId && <p className={styles.muted}>마감일을 비워 두면 상시 모집으로 표시됩니다.</p>}
      </div>
      {recruitmentTarget}
      {projectId && (
        <div className={styles.recruitmentActions}>
          <Link className={styles.button} href={applicantsPath(projectId)}>지원자 보러가기</Link>
          <button
            className={styles.button}
            type="button"
            disabled={pending || recruitmentClosed}
            onClick={onCloseRecruitment}
          >
            지금 마감하기
          </button>
        </div>
      )}
      <div className={styles.field}>
        <h2>프로젝트 기간</h2>
        <div className={styles.dateRow}>
          <ProjectDateInput
            field="projectStartAt"
            label="프로젝트 시작일"
            caption="시작일"
            value={values.projectStartAt}
            disabled={pending}
            onChange={update}
          />
          <ProjectDateInput
            field="projectEndAt"
            label="프로젝트 마감일"
            caption="마감일"
            value={values.projectEndAt}
            error={error}
            disabled={pending}
            onChange={update}
          />
        </div>
        {error && <p id="project-period-error" className={styles.error} role="alert">{error}</p>}
      </div>
    </section>
  );
}

export default function ProjectEditor({ project }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { user } = useAuthSession();
  const draftKey = `pjoin:project-draft:${user.id}:${project?.id ?? "new"}`;
  const [baseline, setBaseline] = useState(() => editorValues(project));
  const [draftValues, setValues] = useState(() => readDraft(draftKey, baseline));
  const [savedRecruitmentClosedAt, setSavedRecruitmentClosedAt] = useState(null);
  const [recruitmentRejectedAsClosed, setRecruitmentRejectedAsClosed] = useState(false);
  const recruitmentClosedAt = project?.recruitmentClosedAt ?? savedRecruitmentClosedAt;
  const today = seoulDate.format(new Date());
  const recruitmentEndAt = project?.recruitmentEndAt === undefined ? baseline.recruitmentEndAt : project.recruitmentEndAt;
  const recruitmentClosed = Boolean(project && (
    project.lifecycleStatus !== "active" || recruitmentClosedAt || recruitmentRejectedAsClosed ||
    (recruitmentEndAt && recruitmentEndAt < today)
  ));
  const savedRecruitmentTarget = project?.recruitmentTarget === undefined
    ? baseline.recruitmentTarget : project.recruitmentTarget?.toString() ?? "";
  const values = recruitmentClosed ? { ...draftValues, recruitmentTarget: savedRecruitmentTarget } : draftValues;
  const savedValues = recruitmentClosed ? { ...baseline, recruitmentTarget: savedRecruitmentTarget } : baseline;
  const [touched, setTouched] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [pending, setPending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [capacityErrorOpen, setCapacityErrorOpen] = useState(false);
  const submitting = useRef(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(savedValues);
  const navigation = useDiscardNavigation(Boolean(project) && dirty, "pjoinProjectEdit");
  const errors = inputErrors(values, project ? baseline : undefined);

  function update(field, value) {
    if (field === "recruitmentTarget" && recruitmentClosed) return;
    const next = { ...values, [field]: value };
    setValues(next);
    setSubmitError(null);
    writeDraft(draftKey, JSON.stringify(next) === JSON.stringify(baseline) ? null : next);
  }

  function touch(field) {
    setTouched((current) => ({ ...current, [field]: true }));
  }

  async function submit(recruitmentOnly = false) {
    if (submitting.current) return;
    if (recruitmentOnly) {
      if (!project || recruitmentClosed) return;
    } else {
      setTouched({ title: true, description: true, submitted: true });
      if (Object.keys(errors).length || (project && !dirty)) return;
    }

    submitting.current = true;
    setPending(true);
    setSubmitError(null);
    const descriptionField = project?.detailDescription ? "detailDescription" : "description";
    const payload = {
      title: values.title.trim(),
      [descriptionField]: values.description.trim(),
      techStackIds: values.techStacks.map(({ techStackId }) => techStackId),
      recruitmentTarget: values.recruitmentTarget.trim() ? Number(values.recruitmentTarget) : null,
    };
    if (JSON.stringify(filledLinks(values.collaborationLinks)) !== JSON.stringify(filledLinks(baseline.collaborationLinks))) {
      payload.collaborationLinks = filledLinks(values.collaborationLinks).map(({ title, url }) => ({
        title: title.trim(),
        url: url.trim(),
      }));
    }
    for (const field of PROJECT_DATE_FIELDS) {
      if (project ? values[field] !== baseline[field] : values[field]) {
        payload[field] = values[field] || null;
      }
    }
    if (project) {
      if (values.title === baseline.title) delete payload.title;
      if (values.description === baseline.description) delete payload[descriptionField];
      if (recruitmentClosed || values.recruitmentTarget === baseline.recruitmentTarget) delete payload.recruitmentTarget;
      if (JSON.stringify(values.techStacks) === JSON.stringify(baseline.techStacks)) delete payload.techStackIds;
    }

    try {
      const saved = await saveProject(project?.id, recruitmentOnly ? { closeRecruitment: true } : payload);
      setSavedRecruitmentClosedAt(saved.recruitmentClosedAt ?? null);
      setRecruitmentRejectedAsClosed(false);
      const next = editorValues(saved);
      if (recruitmentOnly) {
        const nextBaseline = { ...baseline, recruitmentEndAt: next.recruitmentEndAt };
        const nextValues = { ...values, recruitmentEndAt: next.recruitmentEndAt, recruitmentTarget: next.recruitmentTarget };
        setBaseline(nextBaseline);
        setValues(nextValues);
        writeDraft(draftKey, JSON.stringify(nextValues) === JSON.stringify(nextBaseline) ? null : nextValues);
      } else {
        writeDraft(draftKey, null);
        setBaseline(next);
        setValues(next);
      }
      void queryClient.invalidateQueries({ queryKey: PROJECT_LIST_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["participating-projects", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["my-project-selection", user.id] });
      if (project) {
        invalidateDashboardProjectLists();
        queryClient.setQueryData(["project-settings", user.id, project.id], (current) => ({ ...current, ...saved }));
        if (recruitmentOnly) {
          toast("모집을 마감했습니다.");
        } else {
          setSavedOpen(true);
        }
      } else {
        toast("프로젝트를 만들었습니다.");
        router.replace(myProjectPath(saved.id));
      }
    } catch (error) {
      if (error.code === "RECRUITMENT_TARGET_BELOW_MEMBER_COUNT") {
        setCapacityErrorOpen(true);
        return;
      }
      if (error.code === "RECRUITMENT_CLOSED") {
        setRecruitmentRejectedAsClosed(true);
        void queryClient.invalidateQueries({ queryKey: ["project-settings", user.id, project.id] });
      }
      setSubmitError(error);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  function invalidateDashboardProjectLists() {
    const userId = user.userId ?? user.id;
    void queryClient.invalidateQueries({ queryKey: meParticipatingProjectsQueryKey(userId), exact: true });
    void queryClient.invalidateQueries({ queryKey: meApplicationsQueryKey(userId), exact: true });
    void queryClient.invalidateQueries({ queryKey: meBookmarksQueryKey(userId), exact: true });
  }

  async function confirmDelete() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    try {
      await deleteProject(project.id);
      writeDraft(draftKey, null);
      void queryClient.invalidateQueries({ queryKey: PROJECT_LIST_QUERY_KEY });
      invalidateDashboardProjectLists();
      void queryClient.invalidateQueries({ queryKey: ["participating-projects", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["my-project-selection", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["project-settings", user.id, project.id], refetchType: "none" });
      toast("프로젝트를 삭제했습니다.");
      navigation.replace(MY_PROJECTS_PATH);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (submitError?.code === "FORBIDDEN" || submitError?.code === "PROJECT_NOT_FOUND") {
    return <ApiPageErrorState error={submitError} />;
  }

  const editing = Boolean(project);
  const techStackError = submitError?.code === "INVALID_TECH_STACK" ? submitError.message : undefined;
  const techStacks = <TechStackPicker
    value={values.techStacks}
    onChange={(stacks) => update("techStacks", stacks)}
    disabled={pending}
    requiredForProject={!editing}
    error={techStackError}
  />;
  const recruitmentTargetField = (
    <div className={styles.field}>
      <label htmlFor="project-recruitment-target">모집 예정 인원</label>
      <div className={styles.memberTargetInput}>
        <input
          className={styles.control}
          id="project-recruitment-target"
          inputMode="numeric"
          value={values.recruitmentTarget}
          placeholder="선택 입력"
          disabled={pending || recruitmentClosed}
          aria-invalid={Boolean(errors.recruitmentTarget)}
          aria-describedby={recruitmentClosed ? "project-recruitment-target-closed" :
            errors.recruitmentTarget ? "project-recruitment-target-error" : undefined}
          onChange={(event) => update("recruitmentTarget", event.target.value)}
        />
        <span aria-hidden="true">명</span>
      </div>
      {recruitmentClosed && (
        <p id="project-recruitment-target-closed" className={styles.muted}>모집 마감 후에는 인원을 수정할 수 없습니다.</p>
      )}
      {errors.recruitmentTarget && (
        <p id="project-recruitment-target-error" className={styles.error} role="alert">
          {errors.recruitmentTarget}
        </p>
      )}
    </div>
  );
  const descriptionError = touched.description ? errors.description : undefined;
  const titleError = touched.title ? errors.title : undefined;
  const firstError = Object.values(errors)[0];
  const saveButton = (
    <button
      className={`${styles.button} ${styles.primary}`}
      type="submit"
      disabled={pending || (editing ? !dirty : Boolean(firstError))}
    >
      {pending ? "저장 중…" : editing ? "변경사항 저장" : "프로젝트 만들기"}
    </button>
  );

  return (
    <ProjectLayout
      title={editing ? "프로젝트 설정" : "프로젝트 만들기"}
      description={editing ? "프로젝트 정보, 기술 스택, 모집 기간을 관리하세요." : "팀원을 모집할 프로젝트를 등록하세요."}
    >
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }} noValidate>
        <div className={styles.settingsGrid}>
          <section className={`${styles.panel} ${styles.settingsFields}`}>
            <div className={styles.field}>
              <label htmlFor="project-title">프로젝트 제목</label>
              <input
                className={styles.control}
                id="project-title"
                value={values.title}
                placeholder="캠퍼스 분실물 지도"
                required
                disabled={pending}
                aria-invalid={Boolean(titleError)}
                aria-describedby={titleError ? "project-title-error" : undefined}
                onBlur={() => touch("title")}
                onChange={(event) => update("title", event.target.value)}
              />
              {titleError && <p id="project-title-error" className={styles.error} role="alert">{titleError}</p>}
            </div>
            <div className={`${styles.field} ${styles.descriptionField}`}>
              <label htmlFor="project-description">상세 설명</label>
              <textarea
                className={`${styles.control} ${styles.descriptionInput}`}
                id="project-description"
                value={values.description}
                placeholder="프로젝트에서 만들 서비스와 함께할 작업을 소개해 주세요."
                required
                disabled={pending}
                aria-invalid={Boolean(descriptionError)}
                aria-describedby={descriptionError ? "project-description-help project-description-error" : "project-description-help"}
                onBlur={() => touch("description")}
                onChange={(event) => update("description", event.target.value)}
              />
              <p id="project-description-help" className={styles.muted}>
                마크다운을 사용할 수 있어요. 예를 들어 # 제목, **강조**, - 목록을 입력해 보세요.
              </p>
              <details className={styles.descriptionPreview}>
                <summary>마크다운 미리보기</summary>
                {values.description.trim()
                  ? <ProjectDescription>{values.description}</ProjectDescription>
                  : <p className={styles.muted}>상세 설명을 입력하면 여기에 표시됩니다.</p>}
              </details>
              {descriptionError && <p id="project-description-error" className={styles.error} role="alert">{descriptionError}</p>}
            </div>
            {techStacks}
            {submitError && !techStackError && <p className={styles.error} role="alert">{submitError.message}</p>}
          </section>
          <aside className={styles.settingsAside}>
            <ProjectPeriods
              projectId={project?.id}
              values={values}
              error={errors.projectEndAt}
              pending={pending}
              update={update}
              recruitmentTarget={recruitmentTargetField}
              onCloseRecruitment={() => submit(true)}
              recruitmentClosed={recruitmentClosed}
              recruitmentClosedAt={recruitmentClosedAt}
            />
            <CollaborationSpace
              minimumSlots={project ? 2 : 0}
              links={values.collaborationLinks}
              onChange={(links) => update("collaborationLinks", links)}
              disabled={pending}
            />
          </aside>
        </div>
        <div className={styles.settingsActions}>
          {editing && <Link href={myProjectPath(project.id)}>내 프로젝트</Link>}
          {touched.submitted && firstError && <p className={styles.error} role="alert">{firstError}</p>}
          <div className={styles.settingsButtons}>
            {saveButton}
            {editing && (
              <button
                className={`${styles.button} ${styles.deleteButton}`}
                type="button"
                disabled={pending}
                onClick={() => setDeleteOpen(true)}
              >
                프로젝트 삭제
              </button>
            )}
          </div>
        </div>
      </form>
      <Dialog
        open={savedOpen}
        onOpenChange={setSavedOpen}
        title="저장되었습니다"
        width={320}
        className={styles.savedDialog}
        showCloseButton={false}
        footer={(
          <button className={`${styles.button} ${styles.primary}`} type="button" onClick={() => {
            setSavedOpen(false);
            navigation.replace(myProjectPath(project.id));
          }}>
            확인
          </button>
        )}
      />
      <Dialog open={capacityErrorOpen} onOpenChange={setCapacityErrorOpen}
        title="모집인원 변경 불가" description="현재 참여 인원보다 모집인원은 적을 수 없습니다."
        width={400} className={styles.capacityErrorDialog} showCloseButton={false}
        footer={<button className={`${styles.button} ${styles.primary}`} type="button"
          onClick={() => setCapacityErrorOpen(false)}>확인</button>} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="프로젝트를 삭제할까요?"
        description="프로젝트와 관련 지원·멤버 기록이 영구 삭제됩니다."
        confirmLabel="프로젝트 삭제"
        pendingLabel="삭제 중…"
        errorMessage="프로젝트를 삭제하지 못했습니다. 다시 시도해 주세요."
        destructive
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={Boolean(navigation.destination)}
        onOpenChange={navigation.dismiss}
        title="변경사항을 폐기할까요?"
        description="저장하지 않은 변경사항은 사라집니다."
        cancelLabel="계속 편집"
        confirmLabel="변경사항 폐기"
        destructive
        onConfirm={() => {
          writeDraft(draftKey, null);
          setValues(baseline);
          navigation.replace(myProjectPath(project.id));
        }}
      />
    </ProjectLayout>
  );
}
