import DashboardView from "../../../features/dashboard/DashboardView";

export default async function Page({ searchParams }) {
  const { tab } = await searchParams;
  const tabFromUrl = Array.isArray(tab) ? tab[0] : tab;
  return <DashboardView tabFromUrl={tabFromUrl} />;
}
