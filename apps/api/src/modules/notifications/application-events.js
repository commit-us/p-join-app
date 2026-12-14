const retentionMs = 30 * 86_400_000;

export async function notifyRejectedApplications(tx, applications, project, actorId, now) {
  const data = applications.filter(application => application.applicantId !== actorId).map(application => ({
    recipientId: application.applicantId, actorId, type: "APPLICATION_REJECTED", eventId: `${application.id}:rejected`,
    message: `${project.title} 지원이 거절되었습니다.`, targetType: "application", targetId: application.id,
    targetUrl: "/dashboard?tab=applications", createdAt: now, expiresAt: new Date(now.getTime() + retentionMs),
  }));
  if (data.length) await tx.notification.createMany({ data, skipDuplicates: true });
}

export async function notifyApplicationEvent(tx, application, project, actorId, event, now) {
  const toOwner = event === "received" || event === "cancelled";
  const recipientId = toOwner ? project.ownerId : application.applicantId;
  if (recipientId === actorId) return;

  let message;
  if (toOwner) {
    const actor = await tx.user.findUnique({ where: { id: actorId }, select: { nickname: true, status: true } });
    const label = actor?.status === "WITHDRAWN" ? "탈퇴한 사용자가" : `${actor?.nickname ?? "지원자"}님이`;
    message = event === "received" ? `${label} ${project.title}에 지원했습니다.` : `${label} ${project.title} 지원을 취소했습니다.`;
  } else {
    message = `${project.title} 지원이 ${event === "approved" ? "승인" : "거절"}되었습니다.`;
  }

  await tx.notification.createMany({
    data: {
      recipientId, actorId, type: `APPLICATION_${event.toUpperCase()}`, eventId: `${application.id}:${event}`,
      message, targetType: "application", targetId: application.id,
      targetUrl: toOwner ? `/admin/applicants/${project.id}`
        : event === "approved" ? "/dashboard?tab=participating" : "/dashboard?tab=applications",
      createdAt: now, expiresAt: new Date(now.getTime() + retentionMs),
    },
    skipDuplicates: true,
  });
}
