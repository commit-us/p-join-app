"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import ConfirmDialog from "../../../../../components/overlay/ConfirmDialog";
import WorkspaceMembers from "../../../../../features/project-management/WorkspaceMembers";
import styles from "../../../../../features/project-management/ProjectWorkspace.module.css";
import { getMembershipSettings, updateMembership } from "../../../../../lib/auth/client.js";
import { buildLoginHref } from "../../../../../lib/auth/navigation.js";

function MembershipSettings({ id }) {
  const router = useRouter();
  const [settings, setSettings] = useState(null);
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const draftKey = `pjoin:membership-transfer:${id}`;
  const operationLabel = settings?.isOwner ? "소유권 이전" : "프로젝트 나가기";
  const target = settings?.candidates.find((candidate) => candidate.id === targetId);

  useEffect(() => {
    const controller = new AbortController();
    getMembershipSettings(id, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setSettings(data);
      const draft = window.sessionStorage.getItem(draftKey);
      const candidate = data.candidates.find(({ id }) => draft === `${data.actorId}:${id}`);
      setTargetId(candidate?.id ?? "");
      window.sessionStorage.removeItem(draftKey);
    }).catch((error) => {
      if (!controller.signal.aborted) setError(error);
    });
    return () => controller.abort();
  }, [draftKey, id]);

  async function confirmMembership() {
    setError(null);
    try {
      await updateMembership(id, settings.isOwner ? "transfer" : "leave", targetId);
      router.push("/account");
    } catch (error) {
      if (error.status === 401) {
        if (target) window.sessionStorage.setItem(draftKey, `${settings.actorId}:${target.id}`);
        setError(error);
        return;
      }

      if ([400, 403, 404, 409].includes(error.status)) {
        setConfirmationOpen(false);
        setSettings(null);
        setError(error);
        try {
          const { data } = await getMembershipSettings(id);
          setSettings(data);
          setTargetId(data.candidates.some(({ id }) => id === targetId) ? targetId : "");
        } catch (refreshError) {
          setError(refreshError);
        }
        return;
      }

      throw error;
    }
  }

  async function refreshSettings() {
    try {
      const { data } = await getMembershipSettings(id);
      setSettings(data);
      setTargetId(current => data.candidates.some(({ id }) => id === current) ? current : "");
    } catch (failure) {
      setSettings(null);
      setError(failure);
    }
  }

  return (
    <main className={styles.workspace}>
      <header className={styles.pageHeading}>
        <h1>프로젝트 멤버 설정</h1>
        {settings?.title && <p>{settings.title}</p>}
      </header>
      {settings && error?.status !== 401 && <WorkspaceMembers projectId={id} actorId={settings.actorId}
        isOwner={settings.isOwner} onChanged={refreshSettings} />}
      {settings && error?.status !== 401 && (
        <form onSubmit={(event) => {
          event.preventDefault();
          setConfirmationOpen(true);
        }}>
          {settings.isOwner && (
            <label>
              이전할 멤버
              <select value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
                <option value="">멤버 선택</option>
                {settings.candidates.map(({ id, nickname }) => <option key={id} value={id}>{nickname}</option>)}
              </select>
            </label>
          )}
          {settings.isOwner && settings.candidates.length === 0 && <p>소유권을 이전할 멤버가 없습니다.</p>}
          <button disabled={settings.isOwner && !target}>{operationLabel}</button>
        </form>
      )}
      {error && <p role="alert">{error.message}</p>}
      {error?.status === 401 && (
        <Link href={buildLoginHref(`/project/${id}/settings`, { expired: true })}>다시 로그인</Link>
      )}
      <ConfirmDialog
        open={confirmationOpen && Boolean(settings)}
        onOpenChange={setConfirmationOpen}
        title={settings?.isOwner ? "소유권을 이전할까요?" : "프로젝트에서 나갈까요?"}
        description={settings?.isOwner
          ? `${target?.nickname} 님이 새 소유자가 됩니다. 이전 후에는 일반 멤버로 남습니다.`
          : `${settings?.title}에서 나가면 프로젝트 내부 정보에 접근할 수 없습니다. 기존 지원 기록은 보존됩니다.`}
        confirmLabel={operationLabel}
        onConfirm={confirmMembership}
        destructive
      />
    </main>
  );
}

export default function Page() {
  const { id } = useParams();
  return <MembershipSettings key={id} id={id} />;
}
