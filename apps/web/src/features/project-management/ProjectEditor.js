"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import { ApiPageErrorState } from "../../components/page-error-state";
import { useToast } from "../../components/toast/ToastProvider";
import CollaborationSpace, { MAX_COLLABORATION_LINKS, validCollaborationUrl } from "./CollaborationSpace";
import ProjectLayout, { ProjectIcon } from "./ProjectLayout";
import TechStackPicker from "./TechStackPicker";
import { applicantsPath, myProjectPath, saveProject } from "./project-api";
import styles from "./project-management.module.css";

const PROJECT_DATE_FIELDS = ["recruitmentEndAt", "projectStartAt", "projectEndAt"];

function editorValues(project) {
  return {
    title: project?.title ?? "",
    description: project?.detailDescription ?? project?.description ?? "",
    coverImageUrl: project?.coverImageUrl ?? "",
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
      if (canStoreDraftUrl(saved.coverImageUrl)) restored.coverImageUrl = saved.coverImageUrl;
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
      const { coverImageUrl, collaborationLinks } = values;
      window.sessionStorage.setItem(key, JSON.stringify({
        title, description, techStacks, recruitmentTarget, recruitmentEndAt, projectStartAt, projectEndAt,
        ...(canStoreDraftUrl(coverImageUrl) && { coverImageUrl }),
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
  const cover = values.coverImageUrl.trim();
  if (cover && values.coverImageUrl !== baseline?.coverImageUrl) {
    const url = URL.parse(cover);
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      errors.coverImageUrl = "http:// 또는 https://로 시작하는 이미지 주소를 입력해 주세요.";
    }
  }
  const target = values.recruitmentTarget.trim();
  if (target && (!/^\d+$/.test(target) || Number(target) > 2_147_483_647)) {
    errors.recruitmentTarget = "모집 예정 인원은 0 이상의 정수로 입력해 주세요.";
  }
  if (values.collaborationLinks.length > MAX_COLLABORATION_LINKS || values.collaborationLinks.some(({ title, url }) =>
    !title.trim() || title.includes("\0") || !validCollaborationUrl(url.trim()))) {
    errors.collaborationLinks = "모든 협업 링크의 이름과 주소를 입력해 주세요.";
  }
  if (values.projectStartAt && values.projectEndAt && values.projectStartAt > values.projectEndAt) {
    errors.projectEndAt = "프로젝트 마감일은 시작일보다 빠를 수 없습니다.";
  }
  return errors;
}

function CoverField({ value, existing, onChange, error, disabled }) {
  const [editingOverride, setEditing] = useState(null);
  const editing = editingOverride ?? value !== existing;
  return (
    <div className={styles.field}>
      <span className={styles.strongLabel}>대표 이미지</span>
      <div className={styles.imageRow}>
        <ProjectIcon name="cover" size={24} />
        <span>{value.trim() ? "등록된 대표 이미지 주소" : "선택한 이미지가 없습니다"}</span>
        <button
          className={styles.button}
          type="button"
          disabled={disabled}
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          {editing ? "닫기" : value ? "이미지 변경" : "이미지 주소 입력"}
        </button>
      </div>
      {editing && (
        <label className={styles.field}>
          이미지 주소
          <input
            type="url"
            className={styles.control}
            placeholder="https://"
            value={value}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "project-cover-error" : undefined}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
      )}
      {error && <p id="project-cover-error" className={styles.error} role="alert">{error}</p>}
    </div>
  );
}

function RepositorySection() {
  return (
    <section className={styles.repository}>
      <h3><ProjectIcon name="github" size={20} />GitHub 저장소 연결</h3>
      <p className={styles.muted}>저장소 연결은 현재 사용할 수 없습니다.</p>
      <button className={styles.button} type="button" disabled>
        <ProjectIcon name="github-button" size={16} />저장소 연결
      </button>
    </section>
  );
}

function ProjectDateInput({ field, label, value, error, disabled, onChange }) {
  return (
    <label className={styles.date}>
      {!value && <span className={styles.datePlaceholder} aria-hidden="true">{label}</span>}
      <input
        type="date"
        name={field}
        aria-label={label}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "project-period-error" : undefined}
        data-empty={!value}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(field, event.target.value)}
      />
    </label>
  );
}

function ProjectPeriods({ projectId, values, baseline, error, pending, update }) {
  return (
    <section className={`${styles.panel} ${styles.period}`} id="recruitment">
      <div>
        <header>
          <ProjectIcon name="calendar" size={18} />
          <h2>모집 기간</h2>
          <p>모집 마감일을 설정하세요.</p>
        </header>
        <div className={styles.dateRow}>
          <ProjectDateInput
            field="recruitmentEndAt"
            label="모집 마감일"
            value={values.recruitmentEndAt}
            disabled={pending}
            onChange={update}
          />
          <button
            className={`${styles.button} ${styles.primary}`}
            type="submit"
            value="recruitment"
            disabled={pending || !values.recruitmentEndAt || values.recruitmentEndAt === baseline.recruitmentEndAt}
          >
            마감
          </button>
        </div>
      </div>
      <div className={styles.projectPeriod}>
        <header>
          <ProjectIcon name="calendar" size={18} />
          <h2>프로젝트 기간</h2>
          <p>프로젝트 시작일과 마감일을 설정하세요.</p>
        </header>
        <div className={styles.dateRow}>
          <ProjectDateInput
            field="projectStartAt"
            label="프로젝트 시작일"
            value={values.projectStartAt}
            disabled={pending}
            onChange={update}
          />
          <ProjectDateInput
            field="projectEndAt"
            label="프로젝트 마감일"
            value={values.projectEndAt}
            error={error}
            disabled={pending}
            onChange={update}
          />
        </div>
        {error && <p id="project-period-error" className={styles.error} role="alert">{error}</p>}
      </div>
      <Link className={styles.button} href={applicantsPath(projectId)}>지원자 보러가기</Link>
    </section>
  );
}

function useDiscardNavigation(dirty) {
  const router = useRouter();
  const [destination, setDestination] = useState(null);
  const leaving = useRef(false);
  const cleanupTimer = useRef(null);

  useEffect(() => {
    if (!dirty) return;
    window.clearTimeout(cleanupTimer.current);

    const currentUrl = window.location.href;
    const guardKey = "pjoinProjectEdit";
    function pushGuard() {
      window.history.pushState({ ...window.history.state, [guardKey]: true }, "", currentUrl);
    }
    if (!window.history.state?.[guardKey]) pushGuard();

    function onBack(event) {
      if (leaving.current || window.location.href !== currentUrl || event.state?.[guardKey]) return;
      event.stopImmediatePropagation();
      pushGuard();
      setDestination({ back: true });
    }

    function warnOnUnload(event) {
      event.preventDefault();
      event.returnValue = "";
    }

    function interceptLink(event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!link || link.origin !== location.origin || link.hasAttribute("download") ||
          (link.target && link.target !== "_self") ||
          (link.pathname === location.pathname && link.search === location.search)) return;

      event.preventDefault();
      setDestination({ href: `${link.pathname}${link.search}${link.hash}` });
    }

    window.addEventListener("popstate", onBack, true);
    window.addEventListener("beforeunload", warnOnUnload);
    document.addEventListener("click", interceptLink, true);
    return () => {
      window.removeEventListener("popstate", onBack, true);
      window.removeEventListener("beforeunload", warnOnUnload);
      document.removeEventListener("click", interceptLink, true);
      cleanupTimer.current = window.setTimeout(() => {
        if (!leaving.current && window.location.href === currentUrl && window.history.state?.[guardKey]) {
          window.history.back();
        }
      }, 0);
    };
  }, [dirty]);

  return {
    destination,
    dismiss: () => setDestination(null),
    leave: () => {
      leaving.current = true;
      if (destination.back) window.history.go(-2);
      else router.replace(destination.href);
    },
  };
}

export default function ProjectEditor({ project }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { user } = useAuthSession();
  const draftKey = `pjoin:project-draft:${user.id}:${project?.id ?? "new"}`;
  const [baseline, setBaseline] = useState(() => editorValues(project));
  const [values, setValues] = useState(() => readDraft(draftKey, baseline));
  const [touched, setTouched] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(baseline);
  const navigation = useDiscardNavigation(Boolean(project) && dirty);
  const errors = inputErrors(values, project ? baseline : undefined);

  function update(field, value) {
    const next = { ...values, [field]: value };
    setValues(next);
    setSubmitError(null);
    writeDraft(draftKey, JSON.stringify(next) === JSON.stringify(baseline) ? null : next);
  }

  function touch(field) {
    setTouched((current) => ({ ...current, [field]: true }));
  }

  async function submit(event) {
    event.preventDefault();
    const recruitmentOnly = event.nativeEvent.submitter?.value === "recruitment";
    if (submitting.current) return;
    if (recruitmentOnly) {
      if (!project || !values.recruitmentEndAt || values.recruitmentEndAt === baseline.recruitmentEndAt) return;
    } else {
      setTouched({ title: true, description: true, coverImageUrl: true });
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
      coverImageUrl: values.coverImageUrl.trim() || null,
      recruitmentTarget: values.recruitmentTarget.trim() ? Number(values.recruitmentTarget) : null,
    };
    if (!project && values.recruitmentEndAt) payload.recruitmentEndAt = values.recruitmentEndAt;
    if (project) {
      if (JSON.stringify(values.collaborationLinks) !== JSON.stringify(baseline.collaborationLinks)) {
        payload.collaborationLinks = values.collaborationLinks.map(({ title, url }) => ({
          title: title.trim(),
          url: url.trim(),
        }));
      }
      for (const field of PROJECT_DATE_FIELDS) {
        if (values[field] !== baseline[field]) payload[field] = values[field] || null;
      }
      if (values.title === baseline.title) delete payload.title;
      if (values.description === baseline.description) delete payload[descriptionField];
      if (values.coverImageUrl === baseline.coverImageUrl) delete payload.coverImageUrl;
      if (values.recruitmentTarget === baseline.recruitmentTarget) delete payload.recruitmentTarget;
      if (JSON.stringify(values.techStacks) === JSON.stringify(baseline.techStacks)) delete payload.techStackIds;
    }

    try {
      const saved = await saveProject(project?.id, recruitmentOnly
        ? { recruitmentEndAt: values.recruitmentEndAt }
        : payload);
      const next = editorValues(saved);
      if (recruitmentOnly) {
        const nextBaseline = { ...baseline, recruitmentEndAt: next.recruitmentEndAt };
        const nextValues = { ...values, recruitmentEndAt: next.recruitmentEndAt };
        setBaseline(nextBaseline);
        setValues(nextValues);
        writeDraft(draftKey, JSON.stringify(nextValues) === JSON.stringify(nextBaseline) ? null : nextValues);
      } else {
        writeDraft(draftKey, null);
        setBaseline(next);
        setValues(next);
      }
      void queryClient.invalidateQueries({ queryKey: ["owned-projects", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["my-project-selection", user.id] });
      if (project) {
        queryClient.setQueryData(["project-settings", user.id, project.id], (current) => ({ ...current, ...saved }));
        toast(recruitmentOnly ? "모집 마감일을 저장했습니다." : "변경사항을 저장했습니다.");
      } else {
        toast("프로젝트를 만들었습니다.");
        router.replace(myProjectPath(saved.id));
      }
    } catch (error) {
      setSubmitError(error);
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
          disabled={pending}
          aria-invalid={Boolean(errors.recruitmentTarget)}
          aria-describedby={errors.recruitmentTarget ? "project-recruitment-target-error" : undefined}
          onChange={(event) => update("recruitmentTarget", event.target.value)}
        />
        <span aria-hidden="true">명</span>
      </div>
      {errors.recruitmentTarget && (
        <p id="project-recruitment-target-error" className={styles.error} role="alert">
          {errors.recruitmentTarget}
        </p>
      )}
    </div>
  );
  const descriptionError = touched.description ? errors.description : undefined;
  const titleError = touched.title ? errors.title : undefined;
  const saveButton = (
    <button
      className={`${styles.button} ${styles.primary}`}
      type="submit"
      disabled={pending || Boolean(Object.keys(errors).length) || (editing && !dirty)}
    >
      {pending ? "저장 중…" : editing ? "변경사항 저장" : "프로젝트 만들기"}
    </button>
  );

  return (
    <ProjectLayout
      title={editing ? "프로젝트 설정" : "프로젝트 만들기"}
      description={editing ? "프로젝트 정보, 기술 스택, 저장소와 모집 기간을 관리하세요." : "팀원을 모집할 프로젝트를 등록하세요."}
    >
      <form onSubmit={submit} noValidate>
        <div className={editing ? styles.settingsGrid : styles.creationGrid}>
          <section className={`${styles.panel} ${editing ? styles.settingsFields : styles.creationFields}`}>
            {!editing && (
              <header>
                <h2>기본 정보</h2>
                <p className={styles.muted}>프로젝트를 소개할 내용을 작성해 주세요.</p>
              </header>
            )}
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
            <div className={styles.field}>
              <label htmlFor="project-description">상세 설명</label>
              <textarea
                className={`${styles.control} ${styles.descriptionInput}`}
                id="project-description"
                value={values.description}
                placeholder="프로젝트에서 만들 서비스와 함께할 작업을 소개해 주세요."
                required
                disabled={pending}
                aria-invalid={Boolean(descriptionError)}
                aria-describedby={descriptionError ? "project-description-error" : undefined}
                onBlur={() => touch("description")}
                onChange={(event) => update("description", event.target.value)}
              />
              {descriptionError && <p id="project-description-error" className={styles.error} role="alert">{descriptionError}</p>}
            </div>
            {editing && techStacks}
            {editing && recruitmentTargetField}
            <CoverField
              value={values.coverImageUrl}
              existing={baseline.coverImageUrl}
              onChange={(value) => update("coverImageUrl", value)}
              error={errors.coverImageUrl}
              disabled={pending}
            />
            {editing && <div className={styles.actions}>{saveButton}<Link href={myProjectPath(project.id)}>내 프로젝트</Link></div>}
            {submitError && !techStackError && <p className={styles.error} role="alert">{submitError.message}</p>}
          </section>
          {editing ? (
            <aside className={styles.settingsAside}>
              <ProjectPeriods
                projectId={project.id}
                values={values}
                baseline={baseline}
                error={errors.projectEndAt}
                pending={pending}
                update={update}
              />
              <CollaborationSpace
                links={values.collaborationLinks}
                onChange={(links) => update("collaborationLinks", links)}
                disabled={pending}
              />
            </aside>
          ) : (
            <section className={`${styles.panel} ${styles.creationFields}`}>
              <header>
                <h2>프로젝트 설정</h2>
                <p className={styles.muted}>프로젝트에 필요한 정보를 추가해 주세요.</p>
              </header>
              {techStacks}
              {recruitmentTargetField}
              <div className={styles.field}>
                <label htmlFor="creation-recruitment-end">모집 마감일</label>
                <input
                  className={styles.control}
                  id="creation-recruitment-end"
                  type="date"
                  value={values.recruitmentEndAt}
                  disabled={pending}
                  onChange={(event) => update("recruitmentEndAt", event.target.value)}
                />
                <p className={styles.muted}>비워 두면 상시 모집으로 표시됩니다.</p>
              </div>
              <RepositorySection />
            </section>
          )}
        </div>
        {!editing && <div className={styles.createActions}>{saveButton}</div>}
      </form>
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
          navigation.leave();
        }}
      />
    </ProjectLayout>
  );
}
