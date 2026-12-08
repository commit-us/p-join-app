import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../lib/collaboration-api.js', () => ({ request: mocks.request }));
import ScheduleManager from './schedule-manager';
import NotificationPanel from './notification-panel';

afterEach(() => { cleanup(); vi.resetAllMocks(); });

test('일정 등록 폼은 서버에 제목과 시작 시각을 전달한다', async () => {
  mocks.request.mockImplementation(async (_url, options) => options?.method === 'POST' ? {} : { items: [] });
  const user = userEvent.setup();
  render(<ScheduleManager projectId="project-1" />);
  await screen.findByText('표시할 일정이 없습니다.');
  await user.type(screen.getByLabelText('제목'), '팀 회의');
  await user.type(screen.getByLabelText('시작 시각'), '2099-01-01T09:00');
  await user.click(screen.getByRole('button', { name: '일정 등록' }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('/api/projects/project-1/schedules', expect.objectContaining({ method: 'POST', body: expect.stringContaining('팀 회의') })));
});

test('알림 센터는 전체 읽음을 호출하고 목록을 새로고침한다', async () => {
  mocks.request.mockImplementation(async (url) => url.includes('unread-count') ? { count: 1 } : url.includes('read-all') ? { updatedCount: 1 } : { items: [], total: 0 });
  const user = userEvent.setup();
  render(<NotificationPanel full />);
  await screen.findByText('새로운 알림이 없습니다.');
  await user.click(screen.getByRole('button', { name: '모두 읽음' }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('/api/notifications/read-all', { method: 'PATCH' }));
});

test('브라우저 날짜 선택값은 폼 상태 갱신 전 제출해도 사용된다', async () => {
  mocks.request.mockImplementation(async (_url, options) => options?.method === 'POST' ? {} : { items: [] });
  render(<ScheduleManager projectId="project-1" />);
  await screen.findByText('표시할 일정이 없습니다.');
  const input = screen.getByLabelText('시작 시각');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2099-01-01T09:00');
  fireEvent.submit(input.closest('form'));
  await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('/api/projects/project-1/schedules', expect.objectContaining({ method: 'POST' })));
});

test('충돌 후 재저장 시 사용자가 바꾼 필드만 전송한다', async () => {
  const initial = { id: 's1', title: '기존', description: '기존 설명', startsAt: '2099-01-01T00:00:00.000Z', endsAt: null, timezone: 'Asia/Seoul', platform: null, meetingUrl: null, updatedAt: '2026-12-01T00:00:00.000Z' };
  const latest = { ...initial, description: '다른 팀원의 설명', updatedAt: '2026-12-01T00:00:01.000Z' };
  let attempts = 0;
  mocks.request.mockImplementation(async (_url, options) => {
    if (options?.method === 'PATCH') { attempts += 1; if (attempts === 1) throw Object.assign(new Error('변경 충돌'), { status: 409, details: { latest } }); return latest; }
    return { items: [initial] };
  });
  const user = userEvent.setup();
  render(<ScheduleManager projectId="project-1" />);
  await user.click(await screen.findByRole('button', { name: '수정' }));
  await user.clear(screen.getByLabelText('제목'));
  await user.type(screen.getByLabelText('제목'), '내 수정');
  await user.click(screen.getByRole('button', { name: '수정 저장' }));
  expect(await screen.findByText(/다른 팀원의 설명/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '최신 버전 기준으로 다시 저장' }));
  await user.click(screen.getByRole('button', { name: '수정 저장' }));
  await waitFor(() => expect(attempts).toBe(2));
  const patch = mocks.request.mock.calls.filter((call) => call[1]?.method === 'PATCH')[1];
  expect(JSON.parse(patch[1].body)).toEqual({ title: '내 수정', baseUpdatedAt: latest.updatedAt });
});

test('사용자가 선택한 기간의 일정을 조회한다', async () => {
  mocks.request.mockResolvedValue({ items: [] });
  const user = userEvent.setup();
  render(<ScheduleManager projectId="project-1" />);
  await screen.findByText('표시할 일정이 없습니다.');
  await user.type(screen.getByLabelText('조회 시작일'), '2099-01-01');
  await user.type(screen.getByLabelText('조회 종료일'), '2099-01-31');
  await user.click(screen.getByRole('button', { name: '기간 조회' }));
  await waitFor(() => expect(mocks.request.mock.calls.some(([url]) => url.includes('from=') && url.includes('to='))).toBe(true));
});

test('일정 삭제 충돌로 목록을 새로 읽어도 실패 안내를 유지한다', async () => {
  const item = { id: 's1', title: '회의', startsAt: '2099-01-01T00:00:00.000Z', endsAt: null, timezone: 'Asia/Seoul', updatedAt: '2026-12-01T00:00:00.000Z' };
  mocks.request.mockImplementation(async (_url, options) => {
    if (options?.method === 'DELETE') throw Object.assign(new Error('다른 사람이 일정을 변경했습니다.'), { status: 409 });
    return { items: [item] };
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const user = userEvent.setup();
  render(<ScheduleManager projectId="project-1" />);
  await user.click(await screen.findByRole('button', { name: '삭제' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', '다른 사람이 일정을 변경했습니다.');
  await waitFor(() => expect(mocks.request.mock.calls.filter((call) => !call[1]).length).toBeGreaterThan(1));
  expect(screen.getByRole('alert').textContent).toContain('다른 사람이 일정을 변경했습니다.');
  confirm.mockRestore();
});
