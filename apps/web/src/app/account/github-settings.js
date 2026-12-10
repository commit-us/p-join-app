"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import Dialog from "../../components/overlay/Dialog";
import { currentProfileQueryKey } from "../../lib/profile/queries";
import {
  getGitHubRepositories, getGitHubSettings, removeGitHubConnection, saveGitHubSelection, startGitHubConnection,
} from "../../lib/profile/github";
import styles from "./account.module.css";

const MAX_FEATURED = 3;

function readDraft(key) {
  try {
    const draft = JSON.parse(window.sessionStorage.getItem(key));
    if (typeof draft?.connectionId === "string" && Array.isArray(draft.selections) &&
        draft.selections.length <= MAX_FEATURED && draft.selections.every((repo) =>
          typeof repo?.repositoryId === "string" && typeof repo.name === "string")) return draft;
  } catch {
    // Storage may be unavailable.
  }
  return null;
}

const CALLBACK_MESSAGES = {
  connected: "GitHub 계정을 연결했습니다.",
  cancelled: "GitHub 계정 연결을 취소했습니다.",
  conflict: "이미 연결된 GitHub 계정입니다. 기존 연결을 먼저 해제해 주세요.",
  failed: "GitHub 계정을 연결하지 못했습니다. 다시 시도해 주세요.",
};

function RepositoryPicker({ queryKey, selected, onClose, onApply }) {
  const [selection, setSelection] = useState(selected);
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => getGitHubRepositories(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
    gcTime: 0,
    retry: false,
  });
  const repositories = new Map(query.data?.pages.flatMap((page) =>
    page.repositories.map((repo) => [repo.repositoryId, repo])) ?? []);

  function toggle(repo) {
    setSelection((current) => {
      if (current.some(({ repositoryId }) => repositoryId === repo.repositoryId)) {
        return current.filter(({ repositoryId }) => repositoryId !== repo.repositoryId);
      }
      return current.length < MAX_FEATURED ? [...current, repo] : current;
    });
  }

  return (
    <Dialog
      open
      onOpenChange={onClose}
      title="공개 저장소 선택"
      description="프로필에 표시할 대표 프로젝트를 최대 3개 선택하세요."
      footer={(
        <div className={styles.githubPickerFooter}>
          <span role="status">{selection.length} / {MAX_FEATURED}개 선택</span>
          <div className={styles.githubPickerButtons}>
            <button className={styles.secondaryButton} type="button" onClick={onClose}>취소</button>
            <button className={styles.primaryButton} type="button" onClick={() => onApply(selection)}>
              선택 완료
            </button>
          </div>
        </div>
      )}
    >
      <div className={styles.githubPicker}>
        {query.isPending && <p role="status">저장소를 불러오고 있습니다.</p>}
        {query.isError && (
          <div className={styles.githubPickerState}>
            <p role="alert">저장소 목록을 불러오지 못했습니다.</p>
            <button className={styles.secondaryButton} type="button" onClick={() => (
              query.isFetchNextPageError ? query.fetchNextPage() : query.refetch()
            )}>다시 시도</button>
          </div>
        )}
        {query.isSuccess && !repositories.size && <p>선택할 공개 저장소가 없습니다.</p>}
        {repositories.size > 0 && (
          <ul className={styles.githubOptions}>
            {Array.from(repositories.values(), (repo) => {
              const checked = selection.some(({ repositoryId }) => repositoryId === repo.repositoryId);
              return (
                <li key={repo.repositoryId}>
                  <label className={styles.githubOption}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(repo)}
                      disabled={!checked && selection.length >= MAX_FEATURED} />
                    <span>{repo.name}{repo.language && <small>{repo.language}</small>}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {query.hasNextPage && !query.isFetchNextPageError && (
          <button className={styles.secondaryButton} type="button" disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}>
            {query.isFetchingNextPage ? "불러오는 중" : "저장소 더 보기"}
          </button>
        )}
      </div>
    </Dialog>
  );
}

export default function GitHubSettings({ userId, callbackResult }) {
  const queryClient = useQueryClient();
  const profileKey = currentProfileQueryKey(userId);
  const settingsKey = [...profileKey, "github"];
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => getGitHubSettings(signal),
    retry: false,
    gcTime: 0,
  });
  const draftKey = `pjoin:github-featured-draft:${userId}`;
  const [reselectedIds, setReselectedIds] = useState([]);
  const [savedDraft, setSavedDraft] = useState(() => readDraft(draftKey));
  const [draggedId, setDraggedId] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(() => Object.hasOwn(CALLBACK_MESSAGES, callbackResult)
    ? CALLBACK_MESSAGES[callbackResult] : "");
  const [error, setError] = useState("");
  const draft = settings.data?.connectionId === savedDraft?.connectionId ? savedDraft?.selections ?? null : null;
  const serverSelections = settings.data?.selections ?? [];
  const serverById = new Map(serverSelections.map((repo) => [repo.repositoryId, repo]));
  const selected = (draft ?? serverSelections)
    .map((repo) => reselectedIds.includes(repo.repositoryId) ? repo : serverById.get(repo.repositoryId) ?? repo)
    .filter(({ unavailable }) => !unavailable);

  function setDraft(selections) {
    const connectionId = settings.data?.connectionId;
    const next = selections === null ? null : { connectionId, selections };
    if (!next) setReselectedIds([]);
    setSavedDraft(next);
    try {
      if (next) window.sessionStorage.setItem(draftKey, JSON.stringify(next));
      else window.sessionStorage.removeItem(draftKey);
    } catch {
      // Keep the in-memory draft when storage is unavailable.
    }
  }

  async function mutate(action, fallback) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (failure) {
      setError(failure.message || fallback);
      if (failure.code === "GITHUB_SELECTION_CONFLICT" || failure.code === "INVALID_INPUT") {
        setReselectedIds([]);
        await settings.refetch();
      }
    } finally {
      setPending(false);
    }
  }

  function updateSettings(data) {
    queryClient.setQueryData(settingsKey, data);
    void queryClient.invalidateQueries({ queryKey: profileKey, exact: true });
    void queryClient.invalidateQueries({ queryKey: ["project-member-preview"] });
    setDraft(null);
  }

  function applySelection(selection) {
    if (selection.length !== selected.length ||
        selection.some((repo, index) => repo.repositoryId !== selected[index].repositoryId)) {
      setReselectedIds(selection.filter((repo) => serverById.get(repo.repositoryId)?.unavailable)
        .map((repo) => repo.repositoryId));
      setDraft(selection);
    }
    setPickerOpen(false);
  }

  function reorder(from, to) {
    if (from < 0 || from === to) return;
    const ordered = [...selected];
    const [repository] = ordered.splice(from, 1);
    ordered.splice(to, 0, repository);
    setDraft(ordered);
  }

  function endDrag() {
    setDraggedId(null);
    setDropTarget(null);
  }

  const connected = settings.isSuccess && settings.data.connected;
  const unavailable = serverSelections.filter((repo) => repo.unavailable &&
    !selected.some((item) => item.repositoryId === repo.repositoryId));

  return (
    <section className={`${styles.card} ${styles.githubCard}`} aria-label="GitHub 대표 프로젝트">
      <header className={styles.githubHeader}>
        <div>
          <h2>GitHub 대표 프로젝트</h2>
          {connected && <p>연결된 계정 <strong>@{settings.data.login}</strong></p>}
          {settings.isSuccess && !connected && <p>GitHub 계정을 연결해 공개 저장소를 프로필에 표시할 수 있어요.</p>}
        </div>
        {connected && !confirmDisconnect && (
          <button className={styles.githubTextButton} type="button" disabled={pending}
            onClick={() => setConfirmDisconnect(true)}>GitHub 연결 해제</button>
        )}
        {settings.isSuccess && !connected && (
          <button className={styles.secondaryButton} type="button" disabled={pending}
            onClick={() => mutate(async () => {
              window.location.assign(await startGitHubConnection());
            }, "GitHub 연결을 시작하지 못했습니다.")}>GitHub 연결</button>
        )}
      </header>

      {settings.isPending && <p role="status">GitHub 연결을 확인하고 있습니다.</p>}
      {settings.isError && (
        <div className={styles.githubHeader}>
          <p role="alert">GitHub 연결을 확인하지 못했습니다.</p>
          <button className={styles.secondaryButton} type="button" onClick={() => settings.refetch()}>다시 시도</button>
        </div>
      )}
      {connected && (
        <>
          {confirmDisconnect && (
            <div className={styles.githubDisconnect}>
              <p>연결을 해제하면 프로필의 대표 프로젝트가 모두 내려갑니다.</p>
              <div className={styles.githubActions}>
                <button className={styles.githubTextButton} type="button" disabled={pending}
                  onClick={() => setConfirmDisconnect(false)}>취소</button>
                <button className={styles.secondaryButton} type="button" disabled={pending}
                  onClick={() => mutate(async () => {
                    await removeGitHubConnection();
                    updateSettings({ connected: false, connectionId: null, login: null, selections: [] });
                    setPickerOpen(false);
                    setConfirmDisconnect(false);
                    setMessage("GitHub 연결을 해제했습니다.");
                  }, "GitHub 연결을 해제하지 못했습니다.")}>연결 해제 확인</button>
              </div>
            </div>
          )}
          <div className={styles.githubProjects}>
            <div className={styles.githubHeader}>
              <div>
                <h3>선택한 저장소 <span>{selected.length} / {MAX_FEATURED}</span></h3>
              </div>
              <button className={styles.secondaryButton} type="button" disabled={pending}
                aria-haspopup="dialog" onClick={() => setPickerOpen(true)}>저장소 선택</button>
            </div>
            {selected.length > 0 ? (
              <ol className={styles.githubOrder} aria-label="대표 프로젝트 표시 순서">
                {selected.map((repo, index) => (
                  <li key={repo.repositoryId}
                    draggable={selected.length > 1 && !pending}
                    onDragStart={(event) => {
                      if (event.target.closest("a, button")) {
                        event.preventDefault();
                        return;
                      }
                      event.dataTransfer.setData("text/plain", repo.repositoryId);
                      event.dataTransfer.effectAllowed = "move";
                      setDraggedId(repo.repositoryId);
                    }}
                    onDragEnd={endDrag}
                    data-drop-target={dropTarget === repo.repositoryId}
                    onDragOver={(event) => {
                      if (pending || !draggedId || draggedId === repo.repositoryId) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDropTarget(repo.repositoryId);
                    }}
                    onDrop={(event) => {
                      if (pending || !draggedId) return;
                      event.preventDefault();
                      reorder(selected.findIndex(({ repositoryId }) => repositoryId === draggedId), index);
                      endDrag();
                    }}>
                    <div className={styles.githubRepoName}>
                      {repo.url ? (
                        <a href={repo.url} target="_blank" rel="noopener noreferrer">{repo.name}</a>
                      ) : <strong>{repo.name}</strong>}
                      {repo.verificationExpired && <small>공개 상태 확인 대기 중</small>}
                    </div>
                    <div className={styles.githubRowActions}>
                      <div className={styles.githubArrowActions}>
                        <button type="button" disabled={pending || index === 0} onClick={() => reorder(index, index - 1)}
                          aria-label={`${repo.name} 위로 이동`}>↑</button>
                        <button type="button" disabled={pending || index === selected.length - 1}
                          onClick={() => reorder(index, index + 1)} aria-label={`${repo.name} 아래로 이동`}>↓</button>
                      </div>
                      {selected.length > 1 && !pending && (
                        <span className={styles.githubDragHandle} aria-hidden="true"
                          title="드래그하여 순서 변경">⠿</span>
                      )}
                      <button className={styles.githubTextButton} type="button" disabled={pending}
                        onClick={() => setDraft(selected.filter((item) => item.repositoryId !== repo.repositoryId))}
                        aria-label={`${repo.name} 선택 해제`}>제거</button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className={styles.githubEmpty}>선택한 저장소가 없어요.</p>}
            {unavailable.length > 0 && (
              <ul className={styles.githubUnavailable} aria-label="사용할 수 없는 저장소">
                {unavailable.map((repo) => <li key={repo.repositoryId}>{repo.name} · 사용할 수 없는 저장소</li>)}
              </ul>
            )}
          </div>
          {pickerOpen && (
            <RepositoryPicker queryKey={[...settingsKey, "repositories"]} selected={selected}
              onClose={() => setPickerOpen(false)} onApply={applySelection} />
          )}
          <footer className={styles.githubFooter}>
            <div className={styles.githubFeedback}>
              {error && <p className={styles.formError} role="alert">{error}</p>}
              {message && <p className={styles.success} role="status">{message}</p>}
              {draft !== null && !error && !message && <p>저장하면 공개 프로필에 반영돼요.</p>}
            </div>
            <div className={styles.githubActions}>
              {draft !== null && (
                <button className={styles.githubTextButton} type="button" disabled={pending} onClick={() => {
                  setDraft(null);
                  setError("");
                }}>선택 변경 취소</button>
              )}
              <button className={styles.primaryButton} type="button" disabled={pending || draft === null}
                onClick={() => mutate(async () => {
                  updateSettings(await saveGitHubSelection(selected.map(({ repositoryId }) => repositoryId)));
                  setMessage("대표 프로젝트를 저장했습니다.");
                }, "대표 프로젝트를 저장하지 못했습니다.")}>대표 프로젝트 저장</button>
            </div>
          </footer>
        </>
      )}
      {!connected && error && <p className={styles.formError} role="alert">{error}</p>}
      {!connected && message && <p className={styles.success} role="status">{message}</p>}
    </section>
  );
}
