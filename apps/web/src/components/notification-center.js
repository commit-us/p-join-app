'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '../lib/collaboration-api.js';
import styles from './notification-center.module.css';

const labels = { APPLICATION_RECEIVED: '새 지원', APPLICATION_CANCELLED: '지원 취소', APPLICATION_APPROVED: '지원 승인', APPLICATION_REJECTED: '지원 결과', SCHEDULE_CHANGED: '일정 변경' };
const filters = [{ key: 'all', label: '전체' }, { key: 'unread', label: '읽지 않음' }, { key: 'read', label: '읽음' }];
const emptyCounts = { all: 0, unread: 0, read: 0 };

function relativeTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return '방금 전';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}시간 전`;
  if (minutes < 2880) return '어제';
  return new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' }).format(date);
}

function safeTarget(value) {
  return typeof value === 'string' && (/^\/(dashboard|notifications)$/.test(value) || /^\/(project|admin\/applicants)\/[0-9a-f-]{36}$/i.test(value)) ? value : null;
}

export default function NotificationCenter() {
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, counts: emptyCounts });
  const [state, setState] = useState('loading');
  const [toast, setToast] = useState('');
  const [busyId, setBusyId] = useState(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setState('loading');
    try {
      const result = await request(`/api/notifications?page=${page}&limit=20&filter=${filter}`);
      if (current !== generation.current) return;
      setData(result);
      setState('ready');
    } catch {
      if (current === generation.current) setState('error');
    }
  }, [filter, page]);
  useEffect(() => { Promise.resolve().then(load); return () => { generation.current += 1; }; }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener('pjoin-notification-change', refresh);
    return () => window.removeEventListener('pjoin-notification-change', refresh);
  }, [load]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4000); return () => clearTimeout(timer); }, [toast]);

  async function openItem(item) {
    const target = safeTarget(item.targetUrl);
    try {
      if (!item.readAt) {
        await request(`/api/notifications/${item.notificationId}/read`, { method: 'PATCH' });
        window.dispatchEvent(new Event('pjoin-notification-change'));
      }
      if (target) window.location.assign(target);
      else await load();
    } catch (error) {
      if (target && error.status !== 401 && error.status !== 403) window.location.assign(target);
      else setToast('알림을 읽음 처리하지 못했습니다.');
    }
  }
  async function remove(item) {
    setBusyId(item.notificationId);
    try {
      await request(`/api/notifications/${item.notificationId}`, { method: 'DELETE' });
      setToast('알림을 삭제했습니다.');
      window.dispatchEvent(new Event('pjoin-notification-change'));
      if (data.items.length === 1 && page > 1) setPage(page - 1);
      else await load();
    } catch { setToast('알림을 삭제하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setBusyId(null); }
  }
  async function markAll() {
    setBusyId('all');
    try { await request('/api/notifications/read-all', { method: 'PATCH' }); window.dispatchEvent(new Event('pjoin-notification-change')); await load(); }
    catch { setToast('알림을 읽음 처리하지 못했습니다.'); }
    finally { setBusyId(null); }
  }

  return <main className={styles.main}>
    <div className={styles.heading}><h1>알림 센터</h1><p>프로젝트 지원과 팀 활동의 새 소식을 확인하세요.</p></div>
    {state !== 'error' && <>
      <div className={styles.summary}><span>읽지 않은 알림 {data.counts.unread}개</span>{data.counts.unread > 0 && <button type="button" disabled={busyId === 'all'} onClick={markAll}>모두 읽음</button>}</div>
      <div className={styles.tabs} role="tablist" aria-label="알림 필터">{filters.map((item) => <button key={item.key} role="tab" type="button" aria-selected={filter === item.key} className={filter === item.key ? styles.selected : ''} onClick={() => { setFilter(item.key); setPage(1); }}>{item.label} {data.counts[item.key]}</button>)}</div>
    </>}
    <section className={`${styles.card} ${state === 'error' || (state === 'ready' && data.items.length === 0) ? styles.emptyCard : ''}`} aria-label="알림 목록">
      {state === 'loading' && <p className={styles.loading}>알림을 불러오는 중입니다.</p>}
      {state === 'error' && <div className={styles.stateMessage}><h2>알림을 불러오지 못했어요</h2><p>잠시 후 다시 시도해 주세요.</p><button type="button" onClick={load}>다시 시도</button></div>}
      {state === 'ready' && data.items.length === 0 && <div className={styles.stateMessage}><h2>{filter === 'read' ? '읽은 알림이 없어요' : filter === 'unread' ? '읽지 않은 알림이 없어요' : '새 알림이 없어요'}</h2><p>지원 현황과 프로젝트 활동 알림이 도착하면 여기에 표시됩니다.</p></div>}
      {state === 'ready' && data.items.length > 0 && <ul className={styles.list}>{data.items.map((item) => <li className={styles.row} key={item.notificationId}>
        <span className={`${styles.dot} ${item.readAt ? styles.dotHidden : ''}`} aria-hidden="true" />
        <button type="button" className={styles.item} onClick={() => openItem(item)}><strong>{item.title || labels[item.type] || '프로젝트 알림'}</strong><span>{item.message}</span></button>
        <time className={styles.time} dateTime={item.createdAt}>{relativeTime(item.createdAt)}</time>
        {item.readAt && <button type="button" aria-label="알림 삭제" className={styles.delete} disabled={busyId === item.notificationId} onClick={() => remove(item)}>삭제</button>}
      </li>)}</ul>}
    </section>
    {state === 'ready' && data.total > 20 && <nav className={styles.pagination} aria-label="알림 페이지"><button disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button><span>{page} / {Math.ceil(data.total / 20)}</span><button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>다음</button></nav>}
    <p className={styles.footnote}>최근 30일 동안의 알림을 보관합니다.</p>
    {toast && <div className={styles.toast} role="status">{toast}</div>}
  </main>;
}
