"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuthSession } from "../../components/auth-session";
import { ApiPageErrorState } from "../../components/page-error-state";
import ProjectEditor from "./ProjectEditor";
import { ProjectLoading } from "./ProjectLayout";
import { getOwnedProject } from "./project-api";

export default function ProjectSettings({ projectId }) {
  const { user } = useAuthSession();
  const query = useQuery({
    queryKey: ["project-settings", user.id, projectId],
    queryFn: ({ signal }) => getOwnedProject(projectId, signal),
  });

  if (query.isPending) return <ProjectLoading />;
  if (query.isError) return <ApiPageErrorState error={query.error} onRetry={query.refetch} />;
  return <ProjectEditor key={`${user.id}:${query.data.id}`} project={query.data} />;
}
