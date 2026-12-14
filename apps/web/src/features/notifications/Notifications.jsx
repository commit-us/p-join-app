"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import Popover from "../../components/overlay/Popover";
import dropdownStyles from "../../components/dropdown/Dropdown.module.css";
import { useToast } from "../../components/toast/ToastProvider";
import { apiRequest } from "../../lib/api/client";
import { authenticatedMutation } from "../../lib/auth/client";
import styles from "./Notifications.module.css";

const base = "/api/notifications";
const pageSize = 20;
const syncKey = "pjoin:notification-change";
const labels = { all: "전체", unread: "읽지 않음", read: "읽음" };
const koreanDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
const projectTarget = /^\/admin\/applicants\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dashboardTarget = /^\/dashboard\?tab=(participating|applications)$/;

async function read(path, signal) {
  const { data } = await apiRequest(path, { signal, cache: "no-store" }, { notifyOnUnauthenticated: false });
  return data;
}

function notificationKey(userId) {
  return ["notifications", userId];
}

function useNotificationSync(userId) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    function refresh(event) {
      if (event.key === syncKey && event.newValue?.startsWith(`${userId}:`)) {
        void queryClient.invalidateQueries({ queryKey: notificationKey(userId) });
      }
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [queryClient, userId]);
}

function NotificationList({ userId, full, onNavigate }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all");
  const limit = full ? pageSize : 5;
  const key = notificationKey(userId);
  const query = useQuery({ queryKey: [...key, "list", page, limit, filter], enabled: Boolean(userId), gcTime: 0,
    refetchInterval: 45_000, refetchOnWindowFocus: "always", retry: false,
    queryFn: ({ signal }) => read(`${base}?${new URLSearchParams({ page, limit, filter })}`, signal) });
  const change = useMutation({
    mutationFn: ({ action, id }) => {
      if (action === "delete") return authenticatedMutation(`${base}/${id}`, undefined, { method: "DELETE" });
      return authenticatedMutation(action === "all" ? `${base}/read-all` : `${base}/${id}/read`, undefined, { method: "PATCH" });
    },
    onSuccess: (_result, { action }) => {
      void queryClient.invalidateQueries({ queryKey: key });
      try { window.localStorage.setItem(syncKey, `${userId}:${Date.now()}`); } catch { /* The active tab already refreshed. */ }
      if (action === "delete") {
        if (page > 1 && query.data?.items.length === 1) setPage(page - 1);
        toast("알림을 삭제했습니다.");
      }
    },
  });

  async function act(action, id) {
    try {
      await change.mutateAsync({ action, id });
    } catch (error) {
      toast(error.message, { tone: "error" });
    }
  }

  async function open(item) {
    if (change.isPending) return;
    const target = item.targetUrl;
    if (typeof target !== "string" || (!projectTarget.test(target) && !dashboardTarget.test(target))) return;
    try {
      if (!item.readAt) await change.mutateAsync({ action: "read", id: item.id });
    } catch (error) {
      toast("알림을 읽음 처리하지 못했습니다.", { tone: "error" });
      if (error.status !== 0 && error.status < 500) return;
    }
    onNavigate?.();
    router.push(target);
  }

  if (query.isPending) return <p role="status">알림을 불러오는 중입니다.</p>;
  if (query.isError && !query.data) return <div>
    <p role="alert">알림을 불러오지 못했습니다.</p>
    <button type="button" onClick={() => query.refetch()}>다시 시도</button>
  </div>;
  const { items, total, counts } = query.data;
  return <>
    {full && <p className={styles.unreadCount}>읽지 않은 알림 {counts.unread}개</p>}
    {full && <div className={styles.controls}>
      <div role="group" aria-label="알림 필터">
        {Object.entries(labels).map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value}
          onClick={() => { setPage(1); setFilter(value); }}>{label} {counts[value]}</button>)}
      </div>
      <button type="button" disabled={change.isPending || counts.unread === 0} onClick={() => act("all")}>전체 읽음</button>
    </div>}
    {query.isError && <p role="alert">목록을 갱신하지 못했습니다. <button type="button" onClick={() => query.refetch()}>다시 시도</button></p>}
    {items.length === 0 && <p>{filter === "all" ? "새로운 알림이 없습니다." : `${labels[filter]} 알림이 없습니다.`}</p>}
    <ul className={styles.list}>{items.map(item => <li className={styles.row} key={item.id} data-unread={!item.readAt}>
      <button type="button" className={styles.item} disabled={change.isPending} onClick={() => open(item)}>
        <span>{!item.readAt && <span className={styles.unreadLabel}>새 알림 </span>}{item.message}</span>
        <time dateTime={item.createdAt}>{koreanDate.format(new Date(item.createdAt))}</time>
      </button>
      {!item.readAt && !full && <button type="button" className={styles.markRead} disabled={change.isPending}
        aria-label={`${item.message} 읽음 처리`} onClick={() => act("read", item.id)}>읽음</button>}
      {item.readAt && <button type="button" disabled={change.isPending} aria-label={`${item.message} 삭제`}
        onClick={() => act("delete", item.id)}>삭제</button>}
    </li>)}</ul>
    {full && total > pageSize && <nav className={styles.controls} aria-label="알림 페이지">
      <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
      <span>{page} / {Math.ceil(total / pageSize)}</span>
      <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>다음</button>
    </nav>}
  </>;
}

export function NotificationBell({ userId, className }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  const panelId = useId();
  useNotificationSync(userId);
  const count = useQuery({ queryKey: [...notificationKey(userId), "count"], gcTime: 0, retry: false,
    queryFn: ({ signal }) => read(`${base}/unread-count`, signal), refetchInterval: 45_000, refetchOnWindowFocus: "always" }).data?.count ?? 0;

  return <>
    <button type="button" className={`${className} ${styles.bell}`} ref={anchorRef} aria-label={`알림 · 읽지 않은 알림 ${count}개`}
      aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
      <Image src="/notification-bell.svg" width={20} height={20} alt="" />
      {count > 0 && <span className={styles.badge} aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </button>
    <Popover id={panelId} open={open} onOpenChange={setOpen} anchorRef={anchorRef} align="end" aria-label="알림" className={`${dropdownStyles.surface} ${styles.panel}`}>
      <h2><Link href="/notifications" onClick={() => setOpen(false)}>알림</Link></h2>
      <NotificationList userId={userId} onNavigate={() => setOpen(false)} />
    </Popover>
  </>;
}

export function NotificationCenter() {
  const { user } = useAuthSession();
  const userId = user?.userId ?? user?.id;
  useNotificationSync(userId);
  return <main className={styles.center}>
    <header className={styles.heading}>
      <h1>알림 센터</h1>
      <p>프로젝트 지원과 팀 활동의 새 소식을 확인하세요.</p>
    </header>
    <NotificationList key={userId} userId={userId} full />
    <p className={styles.retention}>최근 30일 동안의 알림을 보관합니다.</p>
  </main>;
}
