import { hashPassword } from "../src/auth/password.js";
import { prisma } from "../src/db/client.js";

const TEST_PASSWORD = "00000000";
const ACTIVE_USER_COUNT = 6;
const withdrawnUserNumber = ACTIVE_USER_COUNT + 1;
const usersCreatedAt = new Date("2026-10-01T00:00:00Z");
const reactionCreatedAt = new Date("2026-12-01T00:00:00Z");

function userId(number) {
  return `0f5c5b12-e7b2-44ed-91bf-${String(number).padStart(12, "0")}`;
}

function projectId(number) {
  return `2d16b3ae-8903-4de7-a99a-${String(number).padStart(12, "0")}`;
}

const projectDetails = [
  { title: "스터디 모집 보드", description: "주제별 스터디를 만들고 함께 공부할 팀원을 모집합니다." },
  { title: "스터디 출석 기록", description: "모임별 출석과 지난 참여 기록을 달력으로 확인합니다." },
  {
    title: "스터디 회고 노트",
    description: "매주 배운 내용과 다음 주 목표를 팀원들과 정리합니다.",
    recruitmentEndDate: new Date("2026-12-03"),
    projectStartDate: new Date("2026-12-05"),
    projectEndDate: new Date("2026-12-31"),
  },
  { title: "동네 모임 지도", description: "가까운 지역에서 진행하는 모임과 장소를 지도에서 찾습니다." },
  { title: "독서 기록 관리", description: "읽은 책과 감상을 기록하고 읽을 책을 목록에 추가합니다." },
  { title: "과제 알림 도구", description: "제출 일정과 남은 과제를 모아 마감일 순서대로 살펴봅니다." },
  { title: "점심 메뉴 투표", description: "함께 먹을 점심 메뉴 후보를 모으고 팀원들의 투표를 받습니다." },
  { title: "여행 일정 공유", description: "여행 날짜별 일정과 방문할 장소를 일행과 공유합니다." },
  { title: "습관 기록 도구", description: "반복할 습관을 정하고 날짜마다 실천 결과를 기록합니다." },
  { title: "지출 기록 가계부", description: "일별 지출을 정리하고 항목별 월간 합계를 확인합니다." },
  { title: "운동 기록 달력", description: "운동 종류와 시간을 기록하고 주간 운동량을 확인합니다." },
  { title: "반려동물 돌봄 기록", description: "가족이 산책과 식사 시간을 함께 기록하고 확인합니다." },
  { title: "캠퍼스 분실물 지도", description: "캠퍼스에서 발견한 물건의 위치와 보관 장소를 공유합니다." },
  { title: "오픈소스 이슈 모음", description: "관심 있는 저장소와 처음 기여하기 좋은 이슈를 모읍니다." },
  { title: "회의록 정리 도구", description: "회의에서 정한 사항과 담당자별 후속 작업을 기록합니다." },
  { title: "강의 복습 카드", description: "강의에서 배운 개념을 카드로 만들어 반복해서 복습합니다." },
  { title: "동아리 공지 보드", description: "동아리 행사 일정과 준비물을 공지로 모아 확인합니다." },
  {
    title: "사진 정리 도구",
    description: "행사 사진을 날짜와 주제별로 묶어 찾아보기 쉽게 정리합니다.",
    lifecycleStatus: "completed",
    recruitmentEndDate: new Date("2026-11-18"),
    projectStartDate: new Date("2026-11-21"),
    projectEndDate: new Date("2026-11-30"),
  },
  { title: "포트폴리오 체크리스트", description: "포트폴리오 준비에 필요한 항목을 정리하고 완료 여부를 표시합니다.", lifecycleStatus: "completed" },
  { title: "레시피 검색 도구", description: "집에 있는 재료로 만들 수 있는 요리를 빠르게 찾아봅니다.", lifecycleStatus: "stopped" },
  { title: "중고 나눔 게시판", description: "동네에서 사용하지 않는 물건을 등록하고 이웃에게 나눕니다.", lifecycleStatus: "stopped" },
];

const projects = projectDetails.map(({ lifecycleStatus = "active", ...details }, index) => ({
  ...details,
  id: projectId(index + 1),
  ownerId: userId((index + 1) % ACTIVE_USER_COUNT + 1),
  lifecycleStatus,
  // 마지막 두 프로젝트가 기본 페이지의 커서 경계에서 생성 시각으로 동률입니다.
  createdAt: new Date(Date.UTC(2026, 10, 30 - Math.min(index, projectDetails.length - 2))),
}));

const bookmarks = [
  ...Array.from({ length: 7 }, (_, index) => ({
    userId: userId(1),
    projectId: projectId(index + 1),
    // 마지막 두 북마크의 저장 시각을 맞춰 다음 페이지의 UUID 정렬을 확인합니다.
    createdAt: new Date(reactionCreatedAt.getTime() - Math.min(index, 5) * 60_000),
  })),
  { userId: userId(3), projectId: projectId(1), createdAt: reactionCreatedAt },
];

const likes = [
  { projectNumber: 1, userNumbers: [1, 3, 4, withdrawnUserNumber] },
  { projectNumber: 8, userNumbers: [1, 2] },
].flatMap(({ projectNumber, userNumbers }) => userNumbers.map((number) => ({
  userId: userId(number),
  projectId: projectId(projectNumber),
  createdAt: reactionCreatedAt,
})));

async function seed() {
  const databaseUrl = URL.parse(process.env.DATABASE_URL ?? "");
  const databaseHost = databaseUrl?.hostname;
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(databaseHost)) {
    throw new Error("시드는 로컬 개발 DB에서 실행해 주세요.");
  }
  if ((databaseUrl.searchParams.get("schema") ?? "public") !== "public") {
    throw new Error("시드 초기화는 로컬 DB의 public 스키마를 대상으로 합니다.");
  }

  const users = await Promise.all(Array.from({ length: ACTIVE_USER_COUNT }, async (_, index) => {
    const number = index + 1;
    const loginId = `user${String(number).padStart(2, "0")}`;
    return {
      id: userId(number),
      loginId,
      nickname: `유저${number}`,
      email: `${loginId}@example.test`,
      passwordHash: await hashPassword(TEST_PASSWORD),
      createdAt: usersCreatedAt,
    };
  }));
  users.push({
    id: userId(withdrawnUserNumber),
    nickname: "탈퇴유저",
    status: "WITHDRAWN",
    createdAt: usersCreatedAt,
    withdrawnAt: new Date("2026-12-02T00:00:00Z"),
  });

  const memberships = projects.map(({ id, ownerId, createdAt }) => ({
    projectId: id,
    userId: ownerId,
    joinedAt: createdAt,
  }));

  const { tableCount, inserted } = await prisma.$transaction(async (tx) => {
    const tables = await tx.$queryRaw`
      SELECT format('%I.%I', schemaname, tablename) AS identifier
      FROM pg_catalog.pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
      ORDER BY tablename
    `;
    if (tables.length === 0) {
      throw new Error("초기화할 앱 테이블이 없습니다. 먼저 마이그레이션을 적용해 주세요.");
    }
    // PostgreSQL quotes each identifier. RESTRICT keeps the truncate within this table list.
    const identifiers = tables.map(({ identifier }) => identifier).join(", ");
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${identifiers} RESTART IDENTITY RESTRICT`);

    const userRows = await tx.user.createMany({ data: users });
    const projectRows = await tx.project.createMany({ data: projects });
    const memberRows = await tx.projectMember.createMany({ data: memberships });
    const bookmarkRows = await tx.bookmark.createMany({ data: bookmarks });
    const likeRows = await tx.like.createMany({ data: likes });

    return {
      tableCount: tables.length,
      inserted: {
        users: userRows.count,
        projects: projectRows.count,
        projectMembers: memberRows.count,
        bookmarks: bookmarkRows.count,
        likes: likeRows.count,
      },
    };
  }, { isolationLevel: "Serializable" });

  console.log("초기화한 앱 테이블 수", tableCount);
  console.log("시드 추가 건수", inserted);
}

try {
  await seed();
} finally {
  await prisma.$disconnect();
}
