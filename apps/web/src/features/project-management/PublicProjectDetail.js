"use client";

import { useQuery } from "@tanstack/react-query";
import ProjectOwnerProfile from "./ProjectOwnerProfile";
import { getProject } from "./project-api";

export default function PublicProjectDetail({ id }) {
  const project = useQuery({
    queryKey: ["project-member-preview", id],
    queryFn: ({ signal }) => getProject(id, signal),
  });

  return (
    <main className="page">
      <h1>{project.data?.title ?? "프로젝트 상세"}</h1>
      {project.isPending && <p role="status">프로젝트를 불러오고 있습니다.</p>}
      {project.isError && <p role="alert">프로젝트를 불러오지 못했습니다.</p>}
      {project.data?.owner && (
        <section aria-labelledby="project-owner-title">
          <h2 id="project-owner-title">소유자 프로필</h2>
          <ProjectOwnerProfile profile={project.data.owner} />
        </section>
      )}
    </main>
  );
}
