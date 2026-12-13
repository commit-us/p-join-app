import { notifySessionExpired } from './auth/navigation.js';

export async function request(path, options = {}) {
  const { notifyOnUnauthenticated = true, ...fetchOptions } = options;
  const headers = { Accept: 'application/json', ...fetchOptions.headers };
  if (fetchOptions.method && fetchOptions.method !== 'GET') {
    const response = await fetch('/api/auth/csrf-token', { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error('인증 정보를 확인할 수 없습니다.');
    const { data } = await response.json();
    headers['X-CSRF-Token'] = data.csrfToken;
    if (fetchOptions.body) headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(path, { ...fetchOptions, headers, credentials: 'include', cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error(body?.error?.message || (response.status === 401 ? '로그인이 필요합니다.' : '요청을 처리하지 못했습니다.'));
    error.status = response.status;
    error.code = body?.error?.code;
    error.details = body?.error?.details;
    if (response.status === 401 && notifyOnUnauthenticated) notifySessionExpired();
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
