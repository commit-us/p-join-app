"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";
import Dialog from "../../../../components/overlay/Dialog";
import { ApiClientError, apiRequest } from "../../../../lib/api/client";
import styles from "../ProjectDetail.module.css";

function ProfileAvatar({ avatarUrl, nickname }) {
  if (avatarUrl) {
    return <Image className={styles.avatar} src={avatarUrl} width={56} height={56} alt="" unoptimized />;
  }
  return <span className={styles.avatar} aria-hidden="true">{[...(nickname ?? "")][0] ?? "?"}</span>;
}

export default function OwnerProfile({ owner }) {
  const [open, setOpen] = useState(false);
  const userId = owner?.userId;
  const { data: profile, error, refetch } = useQuery({
    queryKey: ["public-profile", userId],
    enabled: open && Boolean(userId),
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const payload = await apiRequest(
        `/api/users/${encodeURIComponent(userId)}`,
        { cache: "no-store", signal },
        { notifyOnUnauthenticated: false },
      );
      if (!payload?.data) {
        throw new ApiClientError(200, "INVALID_RESPONSE", "공개 프로필 데이터가 없습니다.");
      }
      return payload.data;
    },
  });

  const ownerName = owner?.nickname ?? "모집자 정보 없음";
  const identity = (
    <>
      <ProfileAvatar avatarUrl={owner?.avatarUrl} nickname={owner?.nickname} />
      <span>
        <span className={styles.ownerName}>{ownerName}</span>
        <span className={styles.ownerRole}>프로젝트 모집자</span>
      </span>
    </>
  );

  if (!userId) return <div className={styles.ownerIdentity}>{identity}</div>;

  const notFound = error?.status === 404;
  const websiteUrl = /^https?:\/\//i.test(profile?.websiteUrl ?? "") ? profile.websiteUrl : null;

  return (
    <>
      <button
        className={`${styles.ownerIdentity} ${styles.ownerProfileTrigger}`}
        type="button"
        aria-label={`${ownerName} 공개 프로필 보기`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {identity}
      </button>

      <Dialog open={open} onOpenChange={setOpen} title="모집자 공개 프로필" width={480} height={320}>
        {error ? (
          <div className={styles.profileDetails}>
            <p role="alert">{notFound ? "공개 프로필을 찾을 수 없습니다." : "공개 프로필을 불러오지 못했습니다."}</p>
            {!notFound && (
              <button className={styles.reactionButton} type="button" onClick={() => refetch()}>다시 시도</button>
            )}
          </div>
        ) : !profile ? (
          <p role="status">공개 프로필을 불러오는 중입니다.</p>
        ) : (
          <div className={styles.profileDetails}>
            <div className={styles.profileIdentity}>
              <ProfileAvatar avatarUrl={profile.avatarUrl} nickname={profile.nickname} />
              <p className={styles.ownerName}>{profile.nickname}</p>
            </div>
            <p className={styles.profileBio}>{profile.bio || "등록된 소개가 없습니다."}</p>
            {websiteUrl && (
              <a className={styles.profileLink} href={websiteUrl} target="_blank" rel="noreferrer">
                웹사이트 열기 (새 탭)
              </a>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
