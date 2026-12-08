import DashboardView from "../../../features/dashboard/DashboardView";
import { getDashboardMockProjects } from "../../../features/dashboard/DashboardMockData";
import { getKoreaDate } from "../../../features/dashboard/RecruitmentLabel";

export default function Page() {
  const today = getKoreaDate();
  return <DashboardView projects={getDashboardMockProjects(today)} today={today} />;
}
