import NotificationCenter from '../../components/notification-center';
import AuthRouteGuard from '../../components/AuthRouteGuard';
import { Suspense } from 'react';

export default function NotificationsPage() {
  return <Suspense fallback={<main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>}><AuthRouteGuard><NotificationCenter /></AuthRouteGuard></Suspense>;
}
