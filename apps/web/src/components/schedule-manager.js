'use client';
import { useCallback, useEffect, useState } from 'react';
import { request } from '../lib/collaboration-api.js';
import './schedule-manager.css';

const empty = { title: '', startsAt: '', endsAt: '', platform: '', meetingUrl: '', description: '' };
const localInput = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const show = (iso, timezone) => new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone || 'Asia/Seoul' }).format(new Date(iso));
const formFor = (item) => ({ title: item.title || '', startsAt: localInput(item.startsAt), endsAt: localInput(item.endsAt), platform: item.platform || '', meetingUrl: item.meetingUrl || '', description: item.description || '' });

export default function ScheduleManager({ projectId }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [range, setRange] = useState({ from: '', to: '' });
  const [query, setQuery] = useState('');
  const [conflict, setConflict] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/api/projects/${encodeURIComponent(projectId)}/schedules`;
  const load = useCallback(async () => {
    try { const result = await request(`${path}${query}`); setItems(result.items); setError(''); }
    catch (err) { setError(err.message); }
  }, [path, query]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  const edit = (item) => { const values = formFor(item); setEditing(item); setBaseline(values); setConflict(null); setForm(values); };
  const clear = () => { setEditing(null); setBaseline(null); setConflict(null); setForm(empty); };
  function searchRange(event) {
    event.preventDefault();
    const from = new Date(`${range.from}T00:00:00`);
    const to = new Date(`${range.to}T00:00:00`);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) { setError('조회 시작일과 종료일을 입력해 주세요.'); return; }
    to.setDate(to.getDate() + 1);
    if (to <= from || to - from > 366 * 86400000) { setError('조회 기간은 최대 366일이어야 합니다.'); return; }
    setError('');
    const next = `?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`;
    if (next === query) void load(); else setQuery(next);
  }
  async function save(event) {
    event.preventDefault();
    const draft = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true); setError(''); setNotice('');
    try {
      const startsAt = new Date(draft.startsAt);
      const endsAt = draft.endsAt ? new Date(draft.endsAt) : null;
      if (!Number.isFinite(startsAt.getTime()) || (endsAt && !Number.isFinite(endsAt.getTime()))) throw new Error('올바른 일정 시각을 입력해 주세요.');
      const values = { ...draft, startsAt: startsAt.toISOString(), endsAt: endsAt ? endsAt.toISOString() : null, platform: draft.platform || null, meetingUrl: draft.meetingUrl || null, title: draft.title || null, description: draft.description || null };
      const body = editing ? Object.fromEntries(Object.entries(values).filter(([name]) => draft[name] !== baseline[name])) : values;
      if (editing && Object.keys(body).length === 0) throw new Error('변경할 내용을 입력해 주세요.');
      if (editing) body.baseUpdatedAt = editing.updatedAt;
      await request(editing ? `${path}/${editing.id}` : path, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      const outsideWindow = startsAt.getTime() >= Date.now() + 30 * 86400000;
      clear(); await load();
      setNotice(outsideWindow && !query ? '일정을 저장했습니다. 기본 목록은 30일 이내 일정입니다. 기간을 선택해 확인하세요.' : '일정을 저장했습니다.');
    } catch (err) { setError(err.message); if (err.status === 409) setConflict(err.details?.latest || null); }
    finally { setBusy(false); }
  }
  async function remove(item) {
    if (!window.confirm('이 일정을 삭제할까요?')) return;
    setBusy(true);
    try { await request(`${path}/${item.id}?baseUpdatedAt=${encodeURIComponent(item.updatedAt)}`, { method: 'DELETE' }); await load(); }
    catch (err) { if (err.status === 409 || err.status === 404) await load(); setError(err.message); }
    finally { setBusy(false); }
  }
  const field = (name) => ({ name, value: form[name], onChange: (event) => setForm((previous) => ({ ...previous, [name]: event.target.value })) });
  return <section className="schedules"><div className="schedules-heading"><div><h2>프로젝트 일정</h2><p>함께할 일정을 등록하고 확인하세요.</p></div><button type="button" onClick={load}>새로고침</button></div>
    {error && <p role="alert" className="schedules-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {conflict && <div role="alert">다른 사람이 일정을 변경했습니다. 현재 입력은 유지됩니다. 최신 값: 제목 {conflict.title || '없음'}, 시작 {show(conflict.startsAt, conflict.timezone)}, 종료 {conflict.endsAt ? show(conflict.endsAt, conflict.timezone) : '없음'}, 플랫폼 {conflict.platform || '없음'}, 링크 {conflict.meetingUrl || '없음'}, 설명 {conflict.description || '없음'}. 확인 후 변경한 항목만 다시 저장할 수 있습니다. <button type="button" onClick={() => { setEditing(conflict); setConflict(null); }}>최신 버전 기준으로 다시 저장</button></div>}
    <form className="schedule-range" onSubmit={searchRange}><label>조회 시작일<input type="date" value={range.from} onChange={(event) => setRange((value) => ({ ...value, from: event.target.value }))} /></label><label>조회 종료일<input type="date" value={range.to} onChange={(event) => setRange((value) => ({ ...value, to: event.target.value }))} /></label><button type="submit">기간 조회</button>{query && <button type="button" onClick={() => { setRange({ from: '', to: '' }); setQuery(''); }}>기본 범위</button>}</form>
    <ul className="schedule-list">{items.length === 0 && <li>표시할 일정이 없습니다.</li>}{items.map((item) => <li key={item.id}><div><strong>{item.title || '프로젝트 일정'}</strong><p>{show(item.startsAt, item.timezone)}{item.endsAt ? ` – ${show(item.endsAt, item.timezone)}` : ''}</p>{item.platform && <span>{item.platform} </span>}{item.meetingUrl && <a href={item.meetingUrl} target="_blank" rel="noreferrer">회의 링크</a>}</div><div><button type="button" onClick={() => edit(item)}>수정</button><button type="button" disabled={busy} onClick={() => remove(item)}>삭제</button></div></li>)}</ul>
    <form onSubmit={save} className="schedule-form"><h3>{editing ? '일정 수정' : '일정 등록'}</h3>
      <label>제목<input maxLength={100} {...field('title')} /></label><label>시작 시각<input type="datetime-local" required {...field('startsAt')} /></label><label>종료 시각<input type="datetime-local" {...field('endsAt')} /></label>
      <label>플랫폼<select {...field('platform')}><option value="">선택 안 함</option>{['ZOOM','GOOGLE_MEET','DISCORD','SLACK','ZEP','OFFLINE','ETC'].map((name) => <option key={name}>{name}</option>)}</select></label>
      <label>회의 링크<input type="url" placeholder="https://" {...field('meetingUrl')} /></label><label>설명<textarea maxLength={1000} {...field('description')} /></label>
      <div><button type="submit" disabled={busy}>{busy ? '저장 중' : editing ? '수정 저장' : '일정 등록'}</button>{editing && <button type="button" onClick={clear}>취소</button>}</div>
    </form></section>;
}
