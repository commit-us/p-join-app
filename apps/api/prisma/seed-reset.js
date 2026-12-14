export function requireLocalSeedDatabase() {
  const databaseUrl = URL.parse(process.env.DATABASE_URL ?? "");
  const databaseHost = databaseUrl?.hostname;
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(databaseHost)) {
    throw new Error("시드는 로컬 개발 DB에서 실행해 주세요.");
  }
  if ((databaseUrl.searchParams.get("schema") ?? "public") !== "public") {
    throw new Error("시드 초기화는 로컬 DB의 public 스키마를 대상으로 합니다.");
  }
}

export async function resetSeedTables(tx) {
  const tables = await tx.$queryRaw`
    SELECT format('%I.%I', schemaname, tablename) AS identifier
    FROM pg_catalog.pg_tables
    WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'tech_stacks')
    ORDER BY tablename
  `;
  if (tables.length === 0) {
    throw new Error("초기화할 앱 테이블이 없습니다. 먼저 마이그레이션을 적용해 주세요.");
  }
  // PostgreSQL quotes the identifiers. RESTRICT protects tables outside the list.
  const identifiers = tables.map(({ identifier }) => identifier).join(", ");
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${identifiers} RESTART IDENTITY RESTRICT`);
  return tables.length;
}
