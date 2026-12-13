import { createNotificationService } from './notifications.service.js';

// Invoke inside the same transaction as the actual application state change.
export async function notifyApplicationEvent(tx, event, now = new Date()) {
  const { eventId, type, actorId, ownerId, applicantId, projectId, applicationId, projectTitle, actorNickname } = event;
  const received = type === 'APPLICATION_RECEIVED';
  const cancelled = type === 'APPLICATION_CANCELLED';
  const approved = type === 'APPLICATION_APPROVED';
  const rejected = type === 'APPLICATION_REJECTED';
  if (![received, cancelled, approved, rejected].some(Boolean)) throw new TypeError('Unsupported application event');
  const message = received ? `${actorNickname}님이 ${projectTitle}에 지원했습니다.` : cancelled ? `${actorNickname}님이 ${projectTitle} 지원을 취소했습니다.` : `${projectTitle} 지원이 ${approved ? '승인' : '거절'}되었습니다.`;
  const title = `${projectTitle} · ${received ? '새 지원' : cancelled ? '지원 취소' : approved ? '지원 승인' : '지원 거절'}`;
  return createNotificationService(tx).create({ recipientId: received || cancelled ? ownerId : applicantId, actorId, type, targetType: 'APPLICATION', targetId: applicationId, dedupeKey: eventId, title, message, targetUrl: received || cancelled ? `/admin/applicants/${projectId}` : '/dashboard' }, now);
}
