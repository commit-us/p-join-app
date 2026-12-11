import { Suspense } from "react";
import MyProjects from "../../../../features/project-management/MyProjects";
import { ProjectLoading } from "../../../../features/project-management/ProjectLayout";

export default function Page() {
  return <Suspense fallback={<ProjectLoading />}><MyProjects /></Suspense>;
}
