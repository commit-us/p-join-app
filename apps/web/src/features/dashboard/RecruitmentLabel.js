const KOREA_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const MILLISECONDS_PER_DAY = 86_400_000;

export function getKoreaDate() {
  return KOREA_DATE.format(new Date());
}

export function getRecruitmentLabel({ lifecycleStatus, recruitmentEndAt, recruitmentClosedAt }, today) {
  if (recruitmentClosedAt || lifecycleStatus === "completed" || lifecycleStatus === "stopped") return "모집 마감";
  if (!recruitmentEndAt) return "상시 모집";

  const daysLeft = (Date.parse(recruitmentEndAt) - Date.parse(today)) / MILLISECONDS_PER_DAY;
  if (daysLeft < 0) return "모집 마감";
  if (daysLeft === 0) return "모집 중 · 오늘 마감";
  return `모집 중 · D-${daysLeft}`;
}
