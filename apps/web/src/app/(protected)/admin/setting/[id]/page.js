import ProjectSettings from "../../../../../features/project-management/ProjectSettings";

export default async function Page({ params }) {
  const { id } = await params;
  return <ProjectSettings projectId={id} />;
}
