import NotificationCenter from '../../components/notification-center';
import RequireAuthentication from '../../components/require-authentication';

export default function NotificationsPage() {
  return <RequireAuthentication><NotificationCenter /></RequireAuthentication>;
}
