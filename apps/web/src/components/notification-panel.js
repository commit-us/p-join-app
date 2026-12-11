'use client';
import { useCallback, useEffect, useState } from 'react';
import { request } from '../lib/collaboration-api.js';
import './notification-panel.css';

export default function NotificationPanel({ full = false }) {
  const [open, setOpen] = useState(full);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState('all');
  const load = useCallback(async () => {
    setLoading(true);
    try { const [result, count] = await Promise.all([request(`/api/notifications?page=${page}&limit=20&filter=${filter}`), request('/api/notifications/unread-count')]); setItems(result.items); setTotal(result.total); setUnread(count.count); setError(''); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, [page, filter]);
  useEffect(() => { if (open) Promise.resolve().then(load); }, [open, load]);
  useEffect(() => { if (!full) request('/api/notifications/unread-count', { notifyOnUnauthenticated: false }).then((result) => setUnread(result.count)).catch(() => {}); }, [full]);
  useEffect(() => {
    const refresh = () => {
      if (open) { void load(); return; }
      request('/api/notifications/unread-count', { notifyOnUnauthenticated: false }).then((result) => setUnread(result.count)).catch(() => {});
    };
    window.addEventListener('pjoin-notification-change', refresh);
    return () => window.removeEventListener('pjoin-notification-change', refresh);
  }, [load, open]);
  async function markRead(item, navigate = false) {
    const target = typeof item.targetUrl === 'string' && (/^\/(dashboard|notifications)$/.test(item.targetUrl) || /^\/(project|admin\/applicants)\/[0-9a-f-]{36}$/i.test(item.targetUrl)) ? item.targetUrl : null;
    try {
      if (!item.readAt) { const updated = await request(`/api/notifications/${item.notificationId}/read`, { method: 'PATCH' }); setItems((rows) => rows.map((row) => row.notificationId === updated.notificationId ? updated : row)); window.dispatchEvent(new Event('pjoin-notification-change')); }
      if (navigate && target) window.location.assign(target);
    } catch (err) { setError(err.message); if (navigate && target && err.status !== 401 && err.status !== 403) window.location.assign(target); }
  }
  async function markAll() {
    try { await request('/api/notifications/read-all', { method: 'PATCH' }); window.dispatchEvent(new Event('pjoin-notification-change')); await load(); } catch (err) { setError(err.message); }
  }
  async function remove(item) {
    try { await request(`/api/notifications/${item.notificationId}`, { method: 'DELETE' }); setItems((rows) => rows.filter((row) => row.notificationId !== item.notificationId)); setNotice('알림을 삭제했습니다.'); window.dispatchEvent(new Event('pjoin-notification-change')); } catch (err) { setError(err.message); }
  }
  return <div className={full ? 'alerts alerts-full' : 'alerts'}>
    {!full && <button className="alerts-toggle" type="button" aria-label={unread > 0 ? `알림 ${unread}개` : '알림'} aria-expanded={open} onClick={() => setOpen(!open)}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor"><path d="M12 22a2.1 2.1 0 0 0 2.08-1.8H9.92A2.1 2.1 0 0 0 12 22Zm7-4-1.5-1.8V11a5.5 5.5 0 0 0-4.5-5.41V4a1 1 0 1 0-2 0v1.59A5.5 5.5 0 0 0 6.5 11v5.2L5 18v1h14v-1Z" /></svg>{unread > 0 && <span className="alerts-badge">{unread > 99 ? '99+' : unread}</span>}</button>}
    {open && <section className="alerts-panel" aria-label="알림 목록">
      <div className="alerts-heading"><h2>알림</h2><div>{full && <button type="button" onClick={markAll}>모두 읽음</button>}<button type="button" onClick={load}>새로고침</button></div></div>
      {full && <label>보기 <select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}><option value="all">전체</option><option value="unread">읽지 않음</option></select></label>}
      {loading && <p>불러오는 중입니다.</p>}{error && <p role="alert">{error}</p>}
      {!loading && !error && items.length === 0 && <p>새로운 알림이 없습니다.</p>}
      {notice && <p role="status">{notice}</p>}
      <ul>{items.map((item) => <li key={item.notificationId}><button type="button" onClick={() => markRead(item, true)}><strong>{item.readAt ? '' : '새 알림 · '}{item.message}</strong><span>{new Date(item.createdAt).toLocaleString('ko-KR')}</span></button>{!item.readAt && !full && <button type="button" onClick={() => markRead(item)}>읽음으로 표시</button>}{item.readAt && <button type="button" onClick={() => remove(item)}>삭제</button>}</li>)}</ul>
      {full && total > 20 && <nav aria-label="알림 페이지"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button> {page} / {Math.ceil(total / 20)} <button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>다음</button></nav>}
    </section>}
  </div>;
}
