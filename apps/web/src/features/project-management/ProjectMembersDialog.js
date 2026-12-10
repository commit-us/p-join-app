"use client";

import { useQuery } from "@tanstack/react-query";
import ProjectOwnerProfile from "./ProjectOwnerProfile";
import Dialog from "../../components/overlay/Dialog";
import { getProject } from "./project-api";
import styles from "./project-management.module.css";

export default function ProjectMembersDialog({ projectId, open, onOpenChange }) {
  const query = useQuery({
    queryKey: ["project-member-preview", projectId],
    queryFn: ({ signal }) => getProject(projectId, signal),
    enabled: open,
    gcTime: 0,
  });
  const owner = query.data?.owner;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="프로젝트 멤버"
      description="현재는 프로젝트 소유자의 공개 프로필을 볼 수 있어요."
    >
      {query.isFetching ? <p role="status">프로필을 불러오고 있습니다.</p> : null}
      {query.isError && (
        <div className={styles.memberError}>
          <p role="alert">프로필을 불러오지 못했습니다.</p>
          <button className={styles.button} type="button" onClick={() => query.refetch()}>다시 시도</button>
        </div>
      )}
      {query.isSuccess && !query.isFetching && (owner ? <ProjectOwnerProfile profile={owner} /> : <p>볼 수 있는 공개 프로필이 없습니다.</p>)}
    </Dialog>
  );
}
