"use client";

import { useRouter } from "next/navigation";
import { skipToken, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAuthSession } from "../../../../components/auth-session";
import { useToast } from "../../../../components/toast/ToastProvider";
import { projectReactionMutationKey, updateBookmarkListCache } from "../../../../lib/api/bookmark-cache";
import { getProjectMyState, projectLikeCountQueryKey, projectMyStateQueryKey, updateProjectReaction } from "../../../../lib/api/projects";
import { buildLoginHref } from "../../../../lib/auth/navigation";
import { AUTH_SESSION_QUERY_KEY } from "../../../../lib/auth/queries";
import LoginPromptDialog from "../../_components/LoginPromptDialog";
import { updateProjectReactionCache } from "../../../../lib/api/project-reaction-cache";
import ReactionIcon from "../../_components/ReactionIcon";
import styles from "../ProjectDetail.module.css";

const REACTION_INTENT_PARAM = "reactionIntent";
const REACTION_INTENT_KEY = "pjoin:pending-detail-reaction";
const REACTION_INTENT_TTL_MS = 15 * 60_000;

function buildReactionLoginHref(projectId, reaction) {
  const url = new URL(window.location.href);
  url.searchParams.delete(REACTION_INTENT_PARAM);
  try {
    const token = window.crypto.randomUUID();
    window.sessionStorage.setItem(REACTION_INTENT_KEY, JSON.stringify({
      token, projectId, reaction, expiresAt: Date.now() + REACTION_INTENT_TTL_MS,
    }));
    url.searchParams.set(REACTION_INTENT_PARAM, token);
  } catch {
    // Allow login when session storage is unavailable.
  }
  return buildLoginHref(url.pathname + url.search + url.hash);
}

function consumeReactionIntent(projectId) {
  const url = new URL(window.location.href);
  const token = url.searchParams.get(REACTION_INTENT_PARAM);
  if (!token) return null;

  url.searchParams.delete(REACTION_INTENT_PARAM);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);

  try {
    const saved = JSON.parse(window.sessionStorage.getItem(REACTION_INTENT_KEY));
    if (saved?.token !== token) return null;
    window.sessionStorage.removeItem(REACTION_INTENT_KEY);

    if (saved.projectId !== projectId || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      return null;
    }
    return saved.reaction === "like" || saved.reaction === "bookmark" ? saved.reaction : null;
  } catch {
    return null;
  }
}

export default function ProjectReactionState({ projectId, likeCount }) {
  const { status, user, isCheckingOnEntry } = useAuthSession({ verifyOnEntry: true });
  const loginRequired = status === "unauthenticated" || status === "unavailable";
  const router = useRouter();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [loginPrompt, setLoginPrompt] = useState(null);
  const [reactionMotion, setReactionMotion] = useState(null);
  const loginTrigger = useRef(null);
  const userId = user?.userId ?? user?.id;
  const mutationKey = projectReactionMutationKey(userId);
  const reactionFilters = {
    mutationKey,
    exact: true,
    predicate: ({ state: { variables } }) => variables?.id === projectId,
  };
  const isChanging = useIsMutating(reactionFilters) > 0;
  const countKey = projectLikeCountQueryKey(projectId);
  const { data: cachedLikeCount } = useQuery({ queryKey: countKey, queryFn: skipToken });
  const count = cachedLikeCount ?? likeCount;
  const enabled = status === "authenticated" && !isCheckingOnEntry && Boolean(userId);
  const queryKey = projectMyStateQueryKey(userId, projectId);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getProjectMyState(projectId, signal),
    enabled,
    staleTime: 30_000,
    gcTime: 180_000,
    refetchOnMount: !isChanging,
    refetchOnWindowFocus: !isChanging,
    refetchOnReconnect: !isChanging,
  });
  const myState = enabled ? query.data : undefined;
  const currentSessionUser = () => queryClient.getQueryData(AUTH_SESSION_QUERY_KEY)?.user;

  useEffect(() => {
    if (!reactionMotion) return;
    const timer = setTimeout(() => setReactionMotion(null), 240);
    return () => clearTimeout(timer);
  }, [reactionMotion]);

  const { mutate: submitReaction } = useMutation({
    mutationKey,
    mutationFn: updateProjectReaction,
    onMutate: async ({ reaction, active, stateKey, sessionUser }) => {
      await queryClient.cancelQueries({ queryKey: stateKey, exact: true });
      if (sessionUser !== currentSessionUser()) return;

      const previousState = queryClient.getQueryData(stateKey);
      const previousCount = queryClient.getQueryData(countKey) ?? likeCount;
      const field = reaction === "like" ? "isLiked" : "isBookmarked";
      if (!previousState) return;
      setReactionMotion(previous => ({
        reaction,
        name: active ? reaction + "-add" : "remove",
        sequence: (previous?.sequence ?? 0) + 1,
      }));
      queryClient.setQueryData(stateKey, { ...previousState, [field]: active });
      if (reaction === "like" && previousState.isLiked !== active) {
        queryClient.setQueryData(countKey, Math.max(0, previousCount + (active ? 1 : -1)));
      }
      return { previousState, previousCount };
    },
    onError: (_error, { reaction, sessionUser, stateKey }, previous) => {
      if (previous && reaction === "like") {
        queryClient.setQueryData(countKey, previous.previousCount);
      }
      if (sessionUser !== currentSessionUser()) return;
      setReactionMotion(current => current?.reaction === reaction ? null : current);
      if (previous) queryClient.setQueryData(stateKey, previous.previousState);
      const label = reaction === "like" ? "좋아요" : "북마크";
      showToast(`${label} 변경에 실패했습니다`, { tone: "error" });
    },
    onSuccess: (result, variables) => {
      const { reaction, sessionUser, stateKey } = variables;
      if (reaction === "like") queryClient.setQueryData(countKey, result.likeCount);
      if (sessionUser !== currentSessionUser()) return;

      const changes = reaction === "like"
        ? { isLiked: result.isLiked }
        : { isBookmarked: result.isBookmarked };
      queryClient.setQueryData(stateKey, current => current && { ...current, ...changes });
      const updates = [updateProjectReactionCache(queryClient, variables, result, sessionUser)];
      if (reaction === "bookmark" && typeof result.isBookmarked === "boolean") {
        updates.push(
          updateBookmarkListCache(queryClient, variables.scope.userId, variables.id, result.isBookmarked, sessionUser),
        );
      }
      void Promise.all(updates).catch(error => {
        console.error("Failed to update project reaction caches", error);
      });
    },
  });

  const isLiked = myState?.isLiked ?? false;
  const isBookmarked = myState?.isBookmarked ?? false;
  const formattedCount = count.toLocaleString("ko-KR");
  const disabled = isChanging || (!loginRequired && !myState);

  useEffect(() => {
    if (!enabled || !myState || isChanging) return;

    const kind = consumeReactionIntent(projectId);
    if (!kind || (kind === "like" ? myState.isLiked : myState.isBookmarked)) return;

    submitReaction({
      id: projectId,
      reaction: kind,
      active: true,
      scope: { status, userId },
      stateKey: projectMyStateQueryKey(userId, projectId),
      sessionUser: user,
    });
  }, [enabled, isChanging, myState, projectId, status, submitReaction, user, userId]);

  function toggle(kind, trigger) {
    if (disabled || queryClient.isMutating(reactionFilters)) return;
    if (loginRequired) {
      loginTrigger.current = trigger;
      setLoginPrompt(kind);
      return;
    }
    const active = !(kind === "like" ? myState.isLiked : myState.isBookmarked);
    submitReaction({
      id: projectId,
      reaction: kind,
      active,
      scope: { status, userId },
      stateKey: queryKey,
      sessionUser: user,
    });
  }

  return (
    <>
      <LoginPromptDialog
        reaction={loginRequired ? loginPrompt : null}
        onClose={() => {
          setLoginPrompt(null);
          const trigger = loginTrigger.current;
          loginTrigger.current = null;
          if (trigger) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
        }}
        onLogin={() => {
          loginTrigger.current = null;
          setLoginPrompt(null);
          if (loginRequired && loginPrompt) {
            router.push(buildReactionLoginHref(projectId, loginPrompt));
          }
        }}
      />
      <button
        className={styles.reactionButton} type="button" aria-label={`좋아요 ${formattedCount}개`}
        aria-pressed={isLiked} disabled={disabled} onClick={event => toggle("like", event.currentTarget)}
      >
        <ReactionIcon kind="like" active={isLiked} motion={enabled ? reactionMotion : null} unoptimized />
        {formattedCount}
      </button>
      <button
        className={styles.reactionButton} type="button" aria-label="북마크"
        aria-pressed={isBookmarked} disabled={disabled} onClick={event => toggle("bookmark", event.currentTarget)}
      >
        <ReactionIcon kind="bookmark" active={isBookmarked} motion={enabled ? reactionMotion : null} unoptimized />
      </button>
    </>
  );
}
