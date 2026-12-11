"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { skipToken, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useAuthSession } from "../../../../components/auth-session";
import { useToast } from "../../../../components/toast/ToastProvider";
import { getProjectMyState, projectMyStateScopeKey, updateProjectReaction } from "../../../../lib/api/projects";
import { buildLoginHref } from "../../../../lib/auth/navigation";
import { AUTH_SESSION_QUERY_KEY } from "../../../../lib/auth/queries";
import LoginPromptDialog from "../../_components/LoginPromptDialog";
import { updateProjectReactionCache } from "../../../../lib/api/project-reaction-cache";
import styles from "../ProjectDetail.module.css";

export default function ProjectReactionState({ projectId, likeCount }) {
  const { status, user } = useAuthSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [loginPrompt, setLoginPrompt] = useState(null);
  const loginTrigger = useRef(null);
  const mutationKey = ["project-reaction", projectId];
  const isChanging = useIsMutating({ mutationKey, exact: true }) > 0;
  const countKey = ["project-like-count", projectId];
  const { data: cachedLikeCount } = useQuery({ queryKey: countKey, queryFn: skipToken });
  const count = cachedLikeCount ?? likeCount;
  const userId = user?.userId ?? user?.id;
  const enabled = status === "authenticated" && Boolean(userId);
  const queryKey = [...projectMyStateScopeKey(userId), projectId];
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

  const reaction = useMutation({
    mutationKey,
    mutationFn: updateProjectReaction,
    onMutate: async ({ reaction, active, stateKey, sessionUser }) => {
      await queryClient.cancelQueries({ queryKey: stateKey, exact: true });
      if (sessionUser !== currentSessionUser()) return;

      const previousState = queryClient.getQueryData(stateKey);
      const previousCount = queryClient.getQueryData(countKey) ?? likeCount;
      const field = reaction === "like" ? "isLiked" : "isBookmarked";
      if (!previousState) return;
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
      void updateProjectReactionCache(queryClient, variables, result, sessionUser).catch(error => {
        console.error("Failed to update the project list cache", error);
      });
    },
  });

  const isLiked = myState?.isLiked;
  const isBookmarked = myState?.isBookmarked;
  const formattedCount = count.toLocaleString("ko-KR");
  const disabled = isChanging || (status !== "unauthenticated" && !myState);

  function toggle(kind, trigger) {
    if (disabled) return;
    if (status === "unauthenticated") {
      loginTrigger.current = trigger;
      setLoginPrompt(kind);
      return;
    }
    const active = !(kind === "like" ? myState.isLiked : myState.isBookmarked);
    reaction.mutate({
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
        reaction={status === "unauthenticated" ? loginPrompt : null}
        onClose={() => {
          setLoginPrompt(null);
          const trigger = loginTrigger.current;
          loginTrigger.current = null;
          if (trigger) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
        }}
        onLogin={() => {
          loginTrigger.current = null;
          setLoginPrompt(null);
          const { pathname, search, hash } = window.location;
          router.push(buildLoginHref(pathname + search + hash));
        }}
      />
      <button
        className={styles.reactionButton} type="button" aria-label={`좋아요 ${formattedCount}개`}
        aria-pressed={isLiked} disabled={disabled} onClick={event => toggle("like", event.currentTarget)}
      >
        <Image src={isLiked ? "/ic-heart.svg" : "/ic-heart-outline.svg"} width={24} height={24} alt="" unoptimized />
        {formattedCount}
      </button>
      <button
        className={styles.reactionButton} type="button" aria-label="북마크"
        aria-pressed={isBookmarked} disabled={disabled} onClick={event => toggle("bookmark", event.currentTarget)}
      >
        <Image src={isBookmarked ? "/ic-bookmark.svg" : "/ic-bookmark-outline.svg"} width={24} height={24} alt="" unoptimized />
      </button>
    </>
  );
}
