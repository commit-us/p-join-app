import ScheduleManager from '../../../../components/schedule-manager';
import RequireAuthentication from '../../../../components/require-authentication';

export default async function Page({ params }) {
  const { id } = await params;
  return <RequireAuthentication><main className="page"><h1>프로젝트 대시보드</h1><ScheduleManager projectId={id} /></main></RequireAuthentication>;
}
