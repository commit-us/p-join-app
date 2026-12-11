import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../lib/collaboration-api.js', () => ({ request: mocks.request }));
import NotificationPanel from './notification-panel';

afterEach(() => { cleanup(); vi.resetAllMocks(); });

test('알림 센터는 전체 읽음을 호출하고 목록을 새로고침한다', async () => {
  mocks.request.mockImplementation(async (url) => url.includes('unread-count') ? { count: 1 } : url.includes('read-all') ? { updatedCount: 1 } : { items: [], total: 0 });
  const user = userEvent.setup();
  render(<NotificationPanel full />);
  await screen.findByText('새로운 알림이 없습니다.');
  await user.click(screen.getByRole('button', { name: '모두 읽음' }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('/api/notifications/read-all', { method: 'PATCH' }));
});
