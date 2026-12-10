"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Dialog from "../../components/overlay/Dialog";
import { getProject } from "./project-api";
import styles from "./project-management.module.css";

function ProfileCard({ profile }) {
  return (
    <article className={styles.memberProfile}>
      <div className={styles.memberProfileHeader}>
        {profile.avatarUrl ? (
          <Image className={styles.memberAvatar} src={profile.avatarUrl} width={44} height={44} alt="" unoptimized />
        ) : (
          <span className={styles.memberAvatar} aria-hidden="true">{[...profile.nickname][0]}</span>
        )}
        <div>
          <h3>{profile.nickname}</h3>
          <p className={styles.muted}>프로젝트 소유자</p>
        </div>
      </div>
      {profile.bio && <p className={styles.memberBio}>{profile.bio}</p>}
      {profile.websiteUrl && (
        <a className={styles.profileLink} href={profile.websiteUrl} target="_blank" rel="noreferrer">
          포트폴리오 열기 <span aria-hidden="true">↗</span>
        </a>
      )}
      {profile.githubUrl && (
        <a className={styles.profileLink} href={profile.githubUrl} target="_blank" rel="noreferrer">
          GitHub 프로필 열기 <span aria-hidden="true">↗</span>
        </a>
      )}
      {profile.featuredRepositories?.length > 0 && (
        <section aria-label="대표 프로젝트">
          <h4>대표 프로젝트</h4>
          <ul className={styles.featuredRepositories}>
            {profile.featuredRepositories.map((repo) => (
              <li key={repo.url}>
                <a className={styles.profileLink} href={repo.url} target="_blank" rel="noreferrer">{repo.name}</a>
                {repo.description && <p>{repo.description}</p>}
                {repo.language && <small>{repo.language}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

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
      {query.isSuccess && !query.isFetching && (owner ? <ProfileCard profile={owner} /> : <p>볼 수 있는 공개 프로필이 없습니다.</p>)}
    </Dialog>
  );
}
