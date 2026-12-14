"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useAuthSession } from "../../components/auth-session";
import Popover from "../../components/overlay/Popover";
import dropdownStyles from "../../components/dropdown/Dropdown.module.css";
import { useToast } from "../../components/toast/ToastProvider";
import { apiRequest } from "../../lib/api/client";
import { authenticatedMutation } from "../../lib/auth/client";
import styles from "./Notifications.module.css";
import workspaceStyles from "../project-management/ProjectWorkspace.module.css";

const base = "/api/notifications";
const pageSize = 20;
const syncKey = "pjoin:notification-change";
const labels = { all: "전체", unread: "읽지 않음" };
const koreanDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
const projectTarget = /^\/admin\/applicants\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const projectDetailTarget = /^\/project\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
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
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [readIds, setReadIds] = useState([]);
  const limit = full ? pageSize : 5;
  const listFilter = full ? filter : "unread";
  const key = notificationKey(userId);
  const query = useQuery({ queryKey: [...key, "list", page, limit, listFilter], enabled: Boolean(userId), gcTime: 0,
    refetchInterval: 45_000, refetchOnWindowFocus: "always", retry: false,
    queryFn: ({ signal }) => read(`${base}?${new URLSearchParams({ page, limit, filter: listFilter })}`, signal) });
  const change = useMutation({
    mutationFn: async ({ action, id, ids }) => {
      if (action === "deleteSelected") {
        const results = await Promise.allSettled(ids.map(value => authenticatedMutation(`${base}/${value}`, undefined, { method: "DELETE" })));
        return { failed: ids.filter((_value, index) => results[index].status === "rejected") };
      }
      return authenticatedMutation(action === "all" ? `${base}/read-all` : `${base}/${id}/read`, undefined, { method: "PATCH" });
    },
    onSuccess: (result, { action, id, ids }) => {
      if (!full && action === "read") setReadIds(current => [...current, id]);
      void queryClient.invalidateQueries({ queryKey: key });
      try { window.localStorage.setItem(syncKey, `${userId}:${Date.now()}`); } catch { /* The active tab already refreshed. */ }
      if (action === "deleteSelected") {
        setSelected(result.failed);
        if (!result.failed.length) setSelecting(false);
        if (page > 1 && ids.length - result.failed.length === query.data?.items.length) setPage(page - 1);
        toast(result.failed.length ? "일부 알림을 삭제하지 못했습니다. 다시 시도해 주세요." : "선택한 알림을 삭제했습니다.",
          result.failed.length ? { tone: "error" } : undefined);
      }
    },
  });

  async function act(action, id, ids) {
    try {
      await change.mutateAsync({ action, id, ...(ids ? { ids } : {}) });
    } catch (error) {
      toast(error.message, { tone: "error" });
    }
  }

  async function open(item) {
    if (change.isPending) return;
    if (full && selecting) {
      if (item.readAt) toggleSelection(item.id);
      return;
    }
    const target = item.targetUrl;
    if (typeof target !== "string" || (!projectTarget.test(target) && !projectDetailTarget.test(target) && !dashboardTarget.test(target))) return;
    try {
      if (!item.readAt) await change.mutateAsync({ action: "read", id: item.id });
    } catch (error) {
      toast("알림을 읽음 처리하지 못했습니다.", { tone: "error" });
      if (error.status !== 0 && error.status < 500) return;
    }
    onNavigate?.();
    router.push(target);
  }

  if (query.isPending) return <p className={styles.state} role="status">알림을 불러오는 중입니다.</p>;
  if (query.isError && !query.data) return <div className={styles.state}>
    <p role="alert">알림을 불러오지 못했습니다.</p>
    <button type="button" onClick={() => query.refetch()}>다시 시도</button>
  </div>;
  const { total, counts } = query.data;
  const items = full ? query.data.items : query.data.items.filter(item => !item.readAt && !readIds.includes(item.id));
  const deletable = items.filter(item => item.readAt).map(item => item.id);
  const selectedIds = selected.filter(id => deletable.includes(id));
  function toggleSelection(id) {
    setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }
  function resetSelection() { setSelected([]); setSelecting(false); }
  return <>
    {full && <div className={styles.centerToolbar}>
      <p className={styles.unreadCount}>읽지 않은 알림 <strong>{counts.unread}</strong>개</p>
      <div className={workspaceStyles.applicantTabs} role="tablist" aria-label="알림 필터">
        {Object.entries(labels).map(([value, label]) => <button type="button" role="tab" key={value} aria-selected={filter === value}
          disabled={change.isPending}
          onClick={() => { setPage(1); setFilter(value); resetSelection(); }}>{label}<span>{counts[value]}</span></button>)}
      </div>
      <div className={styles.toolbarActions}>
        <button className={styles.readAll} type="button" disabled={change.isPending || counts.unread === 0} onClick={() => act("all")}>전체 읽음</button>
        <button className={styles.trash} type="button" aria-label="알림 선택 삭제" aria-pressed={selecting}
          disabled={change.isPending || deletable.length === 0} onClick={() => { setSelecting(!selecting); setSelected([]); }}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg>
        </button>
        <span className={styles.period}>최근 30일</span>
      </div>
    </div>}
    {full && selecting && <div className={styles.selectionToolbar}>
      <label><input type="checkbox" aria-label="현재 페이지 읽은 알림 전체 선택" disabled={change.isPending}
        checked={deletable.length > 0 && selectedIds.length === deletable.length}
        onChange={event => setSelected(event.target.checked ? deletable : [])} />전체 선택</label>
      <span>읽은 알림만 삭제할 수 있습니다.</span>
      <div><button type="button" disabled={change.isPending} onClick={resetSelection}>취소</button>
        <button type="button" className={styles.deleteSelected} disabled={change.isPending || !selectedIds.length}
          onClick={() => act("deleteSelected", undefined, selectedIds)}>선택 삭제 {selectedIds.length > 0 && `(${selectedIds.length})`}</button></div>
    </div>}
    {query.isError && <p role="alert">목록을 갱신하지 못했습니다. <button type="button" onClick={() => query.refetch()}>다시 시도</button></p>}
    {items.length === 0 && <div className={styles.state}>
      {full && <span className={styles.emptyIcon} aria-hidden="true"><Image src="/notification-bell.svg" width={24} height={24} alt="" /></span>}
      <p>{filter === "all" ? "새로운 알림이 없습니다." : `${labels[filter]} 알림이 없습니다.`}</p>
    </div>}
    <ul className={styles.list}>{items.map(item => <li className={styles.row} key={item.id} data-unread={!item.readAt}>
      {full && selecting && <input className={styles.selectionCheckbox} type="checkbox" aria-label={`${item.message} 선택`}
        disabled={change.isPending || !item.readAt} checked={selectedIds.includes(item.id)} onChange={() => toggleSelection(item.id)} />}
      <button type="button" className={styles.item} disabled={change.isPending} onClick={() => open(item)}>
        <span title={item.message}>{!item.readAt && <span className={styles.unreadLabel}>새 알림 </span>}{item.message}</span>
        <time dateTime={item.createdAt}>{koreanDate.format(new Date(item.createdAt))}</time>
      </button>
      {full && item.readAt && <span className={styles.readStatus}>읽음</span>}
      {!item.readAt && !full && <button type="button" className={styles.markRead} disabled={change.isPending}
        aria-label={`${item.message} 읽음 처리`} onClick={() => act("read", item.id)}>읽음</button>}
    </li>)}</ul>
    {full && total > pageSize && <nav className={styles.controls} aria-label="알림 페이지">
      <button type="button" disabled={page === 1 || change.isPending} onClick={() => { setPage(page - 1); resetSelection(); }}>이전</button>
      <span>{page} / {Math.ceil(total / pageSize)}</span>
      <button type="button" disabled={page * pageSize >= total || change.isPending} onClick={() => { setPage(page + 1); resetSelection(); }}>다음</button>
    </nav>}
  </>;
}

export function NotificationBell({ userId, className }) {
  const [open, setOpen] = useState(false);
  const [panelGap, setPanelGap] = useState(0);
  const [panelWidth, setPanelWidth] = useState(360);
  const anchorRef = useRef(null);
  const panelId = useId();
  useNotificationSync(userId);
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    const header = anchor?.closest("header");
    if (!header) return;
    const explore = anchor.closest("nav")?.querySelector('a[href="/project"]');
    function alignWithHeader() {
      const anchorBox = anchor.getBoundingClientRect();
      setPanelGap(Math.max(0, header.getBoundingClientRect().bottom - anchorBox.bottom));
      const exploreBox = explore?.getBoundingClientRect();
      setPanelWidth(exploreBox?.width > 0 ? Math.max(240, anchorBox.right - exploreBox.left) : 360);
    }
    alignWithHeader();
    const observer = new ResizeObserver(alignWithHeader);
    observer.observe(header);
    observer.observe(anchor);
    if (explore) observer.observe(explore);
    window.addEventListener("resize", alignWithHeader);
    return () => { observer.disconnect(); window.removeEventListener("resize", alignWithHeader); };
  }, [open]);
  const count = useQuery({ queryKey: [...notificationKey(userId), "count"], gcTime: 0, retry: false,
    queryFn: ({ signal }) => read(`${base}/unread-count`, signal), refetchInterval: 45_000, refetchOnWindowFocus: "always" }).data?.count ?? 0;

  return <>
    <button type="button" className={`${className} ${styles.bell}`} ref={anchorRef} aria-label={`알림 · 읽지 않은 알림 ${count}개`}
      aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
      <Image src="/notification-bell.svg" width={20} height={20} alt="" />
      {count > 0 && <span className={styles.badge} aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </button>
    <Popover id={panelId} open={open} onOpenChange={setOpen} anchorRef={anchorRef} align="end" gap={panelGap}
      style={{ "--notification-panel-width": `${panelWidth}px` }}
      aria-label="알림" className={`${dropdownStyles.surface} ${styles.panel}`}>
      <div className={styles.panelHeading}>
        <h2>알림</h2>
        <button type="button" className={styles.close} aria-label="알림 닫기" onClick={() => setOpen(false)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <div className={styles.panelBody}><NotificationList userId={userId} onNavigate={() => setOpen(false)} /></div>
      <Link className={styles.panelFooter} href="/notifications" onClick={() => setOpen(false)}>전체 알림 보기 <span aria-hidden="true">↗</span></Link>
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
    <section className={styles.centerCard} aria-label="알림 목록"><NotificationList key={userId} userId={userId} full /></section>
    <p className={styles.retention}>최근 30일 동안의 알림을 보관합니다.</p>
  </main>;
}
