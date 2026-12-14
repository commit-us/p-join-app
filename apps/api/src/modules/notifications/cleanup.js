function nextCleanup(now) {
  const next = new Date(now);
  next.setUTCHours(18, 0, 0, 0); // 03:00 in Korea.
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

export function startNotificationCleanup(prisma) {
  const schedule = () => {
    const now = new Date();
    const timer = setTimeout(async () => {
      try {
        await prisma.notification.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      } catch (error) {
        console.error("Expired notification cleanup failed", { code: error.code ?? error.name });
      }
      schedule();
    }, nextCleanup(now).getTime() - now.getTime());
    timer.unref();
  };
  schedule();
}
