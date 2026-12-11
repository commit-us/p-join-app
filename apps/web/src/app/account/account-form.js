"use client";

import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError } from "../../lib/api/client";
import {
  changePassword,
  updateProfile,
  uploadProfileAvatar,
} from "../../lib/auth/client";
import { authSessionQueryOptions } from "../../lib/auth/queries";
import { currentProfileQueryKey, currentProfileQueryOptions } from "../../lib/profile/queries";
import { useAuthSession } from "../../components/auth-session";
import ConfirmDialog from "../../components/overlay/ConfirmDialog";
import { useDiscardNavigation } from "../../lib/use-discard-navigation";
import { ApiPageErrorState } from "../../components/page-error-state";
import AccountSecurityCard from "./account-security-card";
import AccountWithdrawalPlaceholder from "./account-withdrawal-placeholder";
import {
  ALLOWED_AVATAR_TYPES,
  MAX_AVATAR_BYTES,
  isProfileTechStackList,
  profileFromPayload,
  requestMessage,
  validatePasswords,
  validateProfile,
} from "./account-validation";
import GitHubSettings from "./github-settings";
import ProfileDetailsForm from "./profile-details-form";
import TechnologyStackCard from "./technology-stack-card";
import styles from "./account.module.css";

const PROFILE_DRAFT_KEY = "pjoin:account-profile-draft";

function saveProfileDraft(userId, values) {
  if (!userId) return;
  try {
    window.sessionStorage.setItem(PROFILE_DRAFT_KEY, JSON.stringify({ userId, values }));
  } catch {
    // Draft recovery is best-effort when browser storage is unavailable.
  }
}

function readProfileDraft(userId) {
  try {
    const draft = JSON.parse(window.sessionStorage.getItem(PROFILE_DRAFT_KEY));
    if (!draft || typeof draft !== "object" ||
        draft.userId !== userId || !draft.values || typeof draft.values !== "object" ||
        typeof draft.values.nickname !== "string" || typeof draft.values.bio !== "string" ||
        typeof draft.values.websiteUrl !== "string") {
      clearProfileDraft();
      return null;
    }
    const { nickname, bio, websiteUrl, techStacks } = draft.values;
    return { nickname, bio, websiteUrl, ...(isProfileTechStackList(techStacks) && { techStacks }) };
  } catch {
    return null;
  }
}

async function createDecodedPreview(file) {
  const preview = URL.createObjectURL(file);
  try {
    if (typeof globalThis.createImageBitmap === "function") {
      const bitmap = await globalThis.createImageBitmap(file);
      bitmap.close?.();
    } else {
      await new Promise((resolve, reject) => {
        const image = new window.Image();
        image.onload = resolve;
        image.onerror = reject;
        image.src = preview;
      });
    }
    return preview;
  } catch (error) {
    URL.revokeObjectURL(preview);
    throw error;
  }
}

function clearProfileDraft() {
  try {
    window.sessionStorage.removeItem(PROFILE_DRAFT_KEY);
  } catch {
    // The server remains authoritative when browser storage is unavailable.
  }
}

export default function AccountForm({ githubResult }) {
  const session = useAuthSession();
  return <AccountEditor key={session.user?.id} session={session} githubResult={githubResult} />;
}

function AccountEditor({ githubResult, session }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { setUnauthenticated, updateAuthenticatedUser, user: authenticatedUser } = session;
  const fileInput = useRef(null);
  const editorMounted = useRef(false);
  const avatarSelectionVersion = useRef(0);
  const mutationInFlight = useRef(false);
  const profileLoadVersion = useRef(0);
  const [userId, setUserId] = useState("");
  const [values, setValues] = useState({ nickname: "", bio: "", websiteUrl: "", techStacks: [] });
  const [savedValues, setSavedValues] = useState(values);
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [passwordVisible, setPasswordVisible] = useState({ currentPassword: false, newPassword: false, confirmPassword: false });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    editorMounted.current = true;
    return () => { editorMounted.current = false; };
  }, []);

  const loadProfile = useCallback(async () => {
    const loadVersion = ++profileLoadVersion.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await queryClient.fetchQuery(currentProfileQueryOptions(authenticatedUser?.id));
      if (profileLoadVersion.current !== loadVersion) return;
      const profile = profileFromPayload({ data });
      const serverValues = {
        nickname: profile?.nickname ?? "",
        bio: profile?.bio ?? "",
        websiteUrl: profile?.websiteUrl ?? "",
        techStacks: profile.techStacks ?? [],
      };
      const draft = readProfileDraft(profile.id);
      setUserId(profile.id);
      setValues({ ...serverValues, ...draft });
      setSavedValues(serverValues);
      if (draft) setSaveMessage("저장되지 않은 입력을 복원했습니다. 확인 후 다시 저장해 주세요.");
      setAvatarUrl(profile?.avatarUrl ?? null);
      updateAuthenticatedUser({ avatarUrl: profile?.avatarUrl ?? null, nickname: profile?.nickname ?? "" }, profile.id);
    } catch (error) {
      if (profileLoadVersion.current === loadVersion) setLoadError(error);
    } finally {
      if (profileLoadVersion.current === loadVersion) setLoading(false);
    }
  }, [authenticatedUser?.id, queryClient, updateAuthenticatedUser]);

  useEffect(() => {
    void loadProfile();
    return () => {
      profileLoadVersion.current += 1;
      void queryClient.cancelQueries({
        queryKey: currentProfileQueryKey(authenticatedUser?.id),
        exact: true,
      });
    };
  }, [authenticatedUser?.id, loadProfile, queryClient]);
  useEffect(() => () => {
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);
  useEffect(() => () => { avatarSelectionVersion.current += 1; }, []);

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    const errorField = field === "techStacks" ? "techStackIds" : field;
    setErrors((current) => ({ ...current, [errorField]: "", form: "" }));
    setSaveMessage("");
  }

  async function selectAvatar(event) {
    if (mutationInFlight.current) {
      event.target.value = "";
      return;
    }
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const selectionVersion = avatarSelectionVersion.current + 1;
    avatarSelectionVersion.current = selectionVersion;
    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setErrors((current) => ({ ...current, avatar: "PNG 또는 JPG 이미지만 선택할 수 있습니다." }));
      return;
    }
    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
      setErrors((current) => ({
        ...current,
        avatar: file.size === 0
          ? "비어 있지 않은 PNG 또는 JPG 이미지를 선택해 주세요."
          : "프로필 사진은 5MB 이하만 선택할 수 있습니다.",
      }));
      return;
    }
    let preview;
    try {
      preview = await createDecodedPreview(file);
    } catch {
      if (avatarSelectionVersion.current === selectionVersion) {
        setErrors((current) => ({ ...current, avatar: "손상되지 않은 PNG 또는 JPG 이미지를 선택해 주세요." }));
      }
      return;
    }
    if (avatarSelectionVersion.current !== selectionVersion) {
      URL.revokeObjectURL(preview);
      return;
    }
    setAvatarPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return preview;
    });
    setAvatarFile(file);
    setErrors((current) => ({ ...current, avatar: "", form: "" }));
    setSaveMessage("");
  }

  async function handleProfileSave(event) {
    event?.preventDefault();
    if (mutationInFlight.current) return;
    const nextErrors = validateProfile(values);
    if (Object.keys(nextErrors).length) {
      setErrors((current) => ({ ...nextErrors, ...(current.avatar ? { avatar: current.avatar } : {}) }));
      return;
    }
    mutationInFlight.current = true;
    setSaving(true);
    setErrors((current) => current.avatar ? { avatar: current.avatar } : {});
    setSaveMessage("");
    const hadAvatarFile = Boolean(avatarFile);
    let profileSaved = false;
    let profileConfirmedByPatch = false;
    let avatarSaved = !avatarFile;
    const { techStacks, ...textValues } = values;
    saveProfileDraft(userId, { ...textValues, ...(techStacksDirty && { techStacks }) });
    try {
      const session = await queryClient.fetchQuery({ ...authSessionQueryOptions(), staleTime: 0 });
      if (!editorMounted.current) return;
      if (session?.user?.id !== userId) {
        setErrors((current) => ({
          ...current,
          form: "로그인한 계정이 변경되었습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.",
        }));
        setSaving(false);
        mutationInFlight.current = false;
        return;
      }
    } catch (error) {
      setErrors((current) => ({
        ...current,
        form: requestMessage(error, "현재 로그인 계정을 확인하지 못했습니다. 다시 시도해 주세요."),
      }));
      setSaving(false);
      mutationInFlight.current = false;
      return;
    }
    try {
      const submittedValues = {
        nickname: values.nickname.trim(),
        bio: values.bio.trim() || null,
        websiteUrl: values.websiteUrl.trim() || null,
      };
      const payload = await updateProfile({
        ...submittedValues,
        ...(techStacksDirty && { techStackIds: values.techStacks.map(({ techStackId }) => techStackId) }),
      });
      const savedProfile = payload?.data;
      const hasSavedTechStacks = isProfileTechStackList(savedProfile?.techStacks);
      const saved = {
        ...submittedValues,
        bio: submittedValues.bio ?? "",
        websiteUrl: submittedValues.websiteUrl ?? "",
        techStacks: hasSavedTechStacks ? savedProfile.techStacks : techStacks,
      };
      setValues(saved);
      setSavedValues(saved);
      queryClient.setQueryData(currentProfileQueryKey(authenticatedUser?.id), savedProfile ?? null);
      profileConfirmedByPatch = techStacksDirty && !textFieldsDirty && !hadAvatarFile && hasSavedTechStacks;
      if (profileConfirmedByPatch) {
        setAvatarUrl(savedProfile.avatarUrl ?? null);
        updateAuthenticatedUser({ avatarUrl: savedProfile.avatarUrl ?? null, nickname: savedProfile.nickname }, userId);
      }
      profileSaved = true;
      clearProfileDraft();
    } catch (error) {
      if (!(error instanceof ApiClientError && error.code === "UNAUTHENTICATED")) clearProfileDraft();
      const field = error instanceof ApiClientError ? error.field : undefined;
      if (["nickname", "bio", "websiteUrl", "techStackIds"].includes(field)) {
        setErrors((current) => ({ ...current, [field]: error.message }));
      } else {
        setErrors((current) => ({ ...current, form: requestMessage(error, "프로필을 저장하지 못했습니다.") }));
      }
    }

    if (!editorMounted.current) return;
    if (avatarFile) {
      try {
        const payload = await uploadProfileAvatar(avatarFile);
        avatarSaved = true;
        setAvatarFile(null);
        setAvatarPreview(null);
        if (typeof payload?.data?.avatarUrl === "string") {
          setAvatarUrl(payload.data.avatarUrl);
          queryClient.setQueryData(currentProfileQueryKey(authenticatedUser?.id), (current) => current
            ? { ...current, avatarUrl: payload.data.avatarUrl }
            : current);
        }
      } catch (error) {
        setErrors((current) => ({ ...current, avatar: requestMessage(error, "프로필 사진을 저장하지 못했습니다.") }));
      }
    }

    let verificationFailed = false;
    if ((profileSaved && !profileConfirmedByPatch) || (hadAvatarFile && avatarSaved)) {
      try {
        const data = await queryClient.fetchQuery({
          ...currentProfileQueryOptions(authenticatedUser?.id),
          staleTime: 0,
        });
        const profile = profileFromPayload({ data });
        if (profileSaved) {
          const saved = {
            nickname: profile.nickname,
            bio: profile.bio ?? "",
            websiteUrl: profile.websiteUrl ?? "",
            techStacks: profile.techStacks ?? [],
          };
          setValues(saved);
          setSavedValues(saved);
        }
        setAvatarUrl(profile.avatarUrl ?? null);
        updateAuthenticatedUser({ avatarUrl: profile.avatarUrl ?? null, nickname: profile.nickname }, userId);
      } catch {
        verificationFailed = true;
      }
    }
    if (verificationFailed) setSaveMessage("변경 사항은 저장됐지만 최신 프로필을 확인하지 못했습니다. 새로고침해 확인해 주세요.");
    else if (profileSaved && avatarSaved) setSaveMessage("프로필을 저장했습니다.");
    else if (profileSaved || (hadAvatarFile && avatarSaved)) setSaveMessage("일부 항목을 저장했습니다. 오류가 있는 항목을 확인해 주세요.");
    setSaving(false);
    mutationInFlight.current = false;
  }

  function updatePassword(field, value) {
    setPasswords((current) => ({ ...current, [field]: value }));
    setPasswordErrors((current) => ({
      ...current,
      [field]: "",
      confirmPassword: field === "currentPassword" ? current.confirmPassword : "",
      form: "",
    }));
  }

  async function handlePasswordChange(event) {
    event.preventDefault();
    if (mutationInFlight.current) return;
    const nextErrors = validatePasswords(passwords);
    if (Object.keys(nextErrors).length) {
      setPasswordErrors(nextErrors);
      return;
    }
    mutationInFlight.current = true;
    setChangingPassword(true);
    setPasswordErrors({});
    try {
      const session = await queryClient.fetchQuery({ ...authSessionQueryOptions(), staleTime: 0 });
      if (session?.user?.id !== userId) {
        setPasswordErrors({ form: "로그인한 계정이 변경되었습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요." });
        return;
      }
      await changePassword(passwords.currentPassword, passwords.newPassword);
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      await setUnauthenticated();
      router.replace("/login?returnTo=%2Faccount&reason=password-changed");
      router.refresh();
    } catch (error) {
      const field = error instanceof ApiClientError ? error.field : undefined;
      if (["currentPassword", "newPassword"].includes(field)) {
        setPasswordErrors({ [field]: error.message });
      } else {
        setPasswordErrors({ form: requestMessage(error, "비밀번호를 변경하지 못했습니다.") });
      }
    } finally {
      setChangingPassword(false);
      mutationInFlight.current = false;
    }
  }

  const displayedAvatar = avatarPreview || avatarUrl;
  const mutationPending = saving || changingPassword;
  const techStacksDirty = values.techStacks.length !== savedValues.techStacks.length ||
    values.techStacks.some(({ techStackId }, index) => techStackId !== savedValues.techStacks[index].techStackId);
  const textFieldsDirty = ["nickname", "bio", "websiteUrl"].some((field) => values[field] !== savedValues[field]);
  const dirty = Boolean(avatarFile) || techStacksDirty || textFieldsDirty;
  const navigation = useDiscardNavigation(!loading && !loadError && dirty, "pjoinProfileEdit");

  return (
    <div className={styles.shell}>
      {loading ? (
        <main className={styles.statusPage} aria-live="polite">프로필을 불러오고 있습니다.</main>
      ) : loadError ? (
        <ApiPageErrorState error={loadError} onRetry={loadProfile} backHref="/dashboard" />
      ) : <main className={styles.main}>
        <div className={styles.profileForm}>
          <div className={styles.titleRow}>
            <div>
              <h1>내 프로필</h1>
              <p>프로필 정보를 관리하세요.</p>
            </div>
            <button className={styles.primaryButton} type="submit" form="profile-form" disabled={mutationPending}>
              {saving ? "저장 중" : "프로필 저장"}
            </button>
          </div>

          {errors.form && <p className={styles.formError} role="alert">{errors.form}</p>}
          {saveMessage && <p className={styles.success} role="status">{saveMessage}</p>}

          <div className={styles.grid}>
            <div className={styles.settingsColumn}>
              <ProfileDetailsForm
                displayedAvatar={displayedAvatar}
                disabled={mutationPending}
                errors={errors}
                fileInput={fileInput}
                onAvatarClick={() => fileInput.current?.click()}
                onAvatarSelect={selectAvatar}
                onFieldChange={updateField}
                onSubmit={handleProfileSave}
                values={values}
              />
              <div className={`${styles.card} ${styles.portfolioCard}`}>
                <label htmlFor="websiteUrl">외부 포트폴리오 URL</label>
                <div className={styles.urlField}>
                  <Image src="/portfolio-link.svg" width={16} height={16} alt="" />
                  <input id="websiteUrl" name="websiteUrl" form="profile-form" type="url" placeholder="https://" value={values.websiteUrl} disabled={mutationPending} aria-invalid={Boolean(errors.websiteUrl)} aria-describedby={errors.websiteUrl ? "url-error" : undefined} onChange={(event) => updateField("websiteUrl", event.target.value)} />
                </div>
                {errors.websiteUrl && <p id="url-error" className={styles.error} role="alert">{errors.websiteUrl}</p>}
              </div>
              <TechnologyStackCard
                value={values.techStacks}
                onChange={(stacks) => updateField("techStacks", stacks)}
                disabled={mutationPending}
                error={errors.techStackIds}
              />
            </div>
            <div className={styles.settingsColumn}>
              <AccountSecurityCard
                changingPassword={changingPassword}
                mutationPending={mutationPending}
                errors={passwordErrors}
                onPasswordChange={updatePassword}
                onPasswordSubmit={handlePasswordChange}
                onTogglePassword={(field) => setPasswordVisible((current) => ({ ...current, [field]: !current[field] }))}
                passwords={passwords}
                passwordVisible={passwordVisible}
              />
              {userId && <GitHubSettings key={userId} userId={userId} callbackResult={githubResult} />}
              <AccountWithdrawalPlaceholder />
            </div>
          </div>
        </div>
      </main>}
      <ConfirmDialog
        open={Boolean(navigation.destination) && dirty}
        onOpenChange={navigation.dismiss}
        title="저장하지 않고 이동할까요?"
        description="저장하지 않은 프로필 변경사항은 사라집니다."
        cancelLabel="계속 편집"
        confirmLabel="저장하지 않고 이동"
        destructive
        onConfirm={() => {
          clearProfileDraft();
          navigation.leave();
        }}
      />
    </div>
  );
}
