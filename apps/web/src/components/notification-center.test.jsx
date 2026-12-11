import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../lib/collaboration-api.js', () => ({ request: mocks.request }));
import NotificationCenter from './notification-center';
import NotificationPanel from './notification-panel';

afterEach(() => { cleanup(); vi.resetAllMocks(); });

test('전체·읽지 않음·읽음 탭과 건수를 표시하고 읽은 알림만 삭제한다', async () => {
  let items = [
    { notificationId: '1', type: 'APPLICATION_RECEIVED', title: '팀 프로젝트 · 새 지원', message: '새 지원이 도착했습니다.', createdAt: new Date().toISOString(), readAt: null },
    { notificationId: '2', type: 'APPLICATION_APPROVED', message: '지원이 승인되었습니다.', createdAt: new Date().toISOString(), readAt: new Date().toISOString() },
  ];
  mocks.request.mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') { items = items.filter((item) => item.notificationId !== '2'); return null; }
    const filter = new URL(url, 'http://local').searchParams.get('filter');
    const filtered = items.filter((item) => filter === 'read' ? item.readAt : filter === 'unread' ? !item.readAt : true);
    return { items: filtered, total: filtered.length, counts: { all: items.length, unread: items.filter((item) => !item.readAt).length, read: items.filter((item) => item.readAt).length } };
  });
  const user = userEvent.setup();
  render(<NotificationCenter />);
  await screen.findByText('새 지원이 도착했습니다.');
  expect(screen.getByText('팀 프로젝트 · 새 지원')).toBeTruthy();
  expect(screen.getByRole('tab', { name: '전체 2' })).toBeTruthy();
  expect(screen.getByRole('tab', { name: '읽지 않음 1' })).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: '읽음 1' }));
  expect(await screen.findByText('지원이 승인되었습니다.')).toBeTruthy();
  expect(screen.queryByText('새 지원이 도착했습니다.')).toBeNull();
  await user.click(screen.getByRole('button', { name: '알림 삭제' }));
  expect((await screen.findByRole('status')).textContent).toContain('알림을 삭제했습니다.');
  await waitFor(() => expect(screen.getByRole('tab', { name: '전체 1' })).toBeTruthy());
});

test('조회 실패 시 다시 시도할 수 있다', async () => {
  mocks.request.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ items: [], total: 0, counts: { all: 0, unread: 0, read: 0 } });
  const user = userEvent.setup();
  render(<NotificationCenter />);
  expect(await screen.findByText('알림을 불러오지 못했어요')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(await screen.findByText('새 알림이 없어요')).toBeTruthy();
});

test('헤더에서 읽음 상태가 바뀌면 센터의 건수도 갱신한다', async () => {
  let unread = 1;
  mocks.request.mockImplementation(async () => ({ items: [], total: 1, counts: { all: 1, unread, read: 1 - unread } }));
  render(<NotificationCenter />);
  expect(await screen.findByRole('tab', { name: '읽지 않음 1' })).toBeTruthy();
  unread = 0;
  await act(async () => { window.dispatchEvent(new Event('pjoin-notification-change')); });
  expect(await screen.findByRole('tab', { name: '읽지 않음 0' })).toBeTruthy();
});

test('헤더 패널에서 읽은 알림을 삭제하면 센터 목록도 갱신한다', async () => {
  let items = [{ notificationId: '2', type: 'APPLICATION_APPROVED', message: '지원이 승인되었습니다.', createdAt: new Date().toISOString(), readAt: new Date().toISOString() }];
  mocks.request.mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') { items = []; return null; }
    if (url.includes('unread-count')) return { count: 0 };
    return { items, total: items.length, counts: { all: items.length, unread: 0, read: items.length } };
  });
  const user = userEvent.setup();
  render(<><NotificationPanel /><NotificationCenter /></>);
  await screen.findByText('지원이 승인되었습니다.');
  await user.click(screen.getByRole('button', { name: '알림' }));
  await user.click(await screen.findByRole('button', { name: '삭제' }));
  await waitFor(() => expect(screen.getByRole('tab', { name: '전체 0' })).toBeTruthy());
});
