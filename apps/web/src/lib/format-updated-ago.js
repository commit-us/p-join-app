const calendarFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

function calendarFields(date) {
  return Object.fromEntries(calendarFormat.formatToParts(date)
    .filter(part => part.type !== "literal")
    .map(part => [part.type, Number(part.value)]));
}

function completedMonths(updatedAt, now) {
  const start = calendarFields(updatedAt);
  const end = calendarFields(now);
  const months = (end.year - start.year) * 12 + end.month - start.month;
  const anniversaryDay = Math.min(start.day, new Date(Date.UTC(end.year, end.month, 0)).getUTCDate());
  const anniversary = Date.UTC(end.year, end.month - 1, anniversaryDay,
    start.hour, start.minute, start.second, updatedAt.getUTCMilliseconds());
  const current = Date.UTC(end.year, end.month - 1, end.day,
    end.hour, end.minute, end.second, now.getUTCMilliseconds());
  return current < anniversary ? months - 1 : months;
}

export function formatUpdatedAgo(value, now) {
  if (!value) return "—";
  const updatedAt = new Date(value);
  if (Number.isNaN(updatedAt.getTime())) return "—";

  const minutes = Math.floor((now - updatedAt) / 60_000);
  if (minutes < 1) return "방금 전";
  if (minutes < 60) return `${minutes}분 전`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}일 전`;
  if (days >= 28) {
    const months = completedMonths(updatedAt, now);
    if (months >= 12) return `${Math.floor(months / 12)}년 전`;
    if (months >= 1) return `${months}개월 전`;
  }

  return `${Math.floor(days / 7)}주 전`;
}
