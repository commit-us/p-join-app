export function nextCleanup(now) {
  const next = new Date(now);
  next.setUTCHours(18, 0, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}
export async function purgeExpired(prisma, now = new Date()) {
  const result = await prisma.notification.deleteMany({ where: { expiresAt: { lte: now } } });
  return result.count;
}
// Starts only when the hosting server explicitly invokes it; safe in multiple replicas.
export function startNotificationCleanup(prisma, onError = console.error) {
  let stopped = false;
  let timer;
  const schedule = () => {
    if (stopped) return;
    const now = new Date();
    timer = setTimeout(async () => {
      try { await purgeExpired(prisma); } catch (error) { onError('알림 정리 실패', error); }
      schedule();
    }, nextCleanup(now).getTime() - now.getTime());
    timer.unref();
  };
  schedule();
  return () => { stopped = true; clearTimeout(timer); };
}
