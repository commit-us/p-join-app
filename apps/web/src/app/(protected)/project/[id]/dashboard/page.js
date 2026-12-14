import WorkspaceDashboard from "../../../../../features/project-management/WorkspaceDashboard";

export default async function Page({ params }) {
  const { id } = await params;
  return <WorkspaceDashboard key={id} projectId={id} />;
}
