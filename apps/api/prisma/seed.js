import { hashPassword } from "../src/auth/password.js";
import { prisma } from "../src/db/client.js";

const TEST_PASSWORD = "00000000";
const ACTIVE_USER_COUNT = 8;
const withdrawnUserNumber = ACTIVE_USER_COUNT + 1;
const usersCreatedAt = new Date("2026-10-01T00:00:00Z");
const seedNow = new Date();
const HOUR_MS = 60 * 60 * 1000;
const KOREA_OFFSET_MS = 9 * HOUR_MS;
const koreanToday = new Date(seedNow.getTime() + KOREA_OFFSET_MS).toISOString().slice(0, 10);
const reactionCreatedAt = seedNow;

function projectDate(daysFromToday) {
  const date = new Date(koreanToday);
  date.setUTCDate(date.getUTCDate() + daysFromToday);
  return date;
}

const guideParagraphs = [
  "이번 프로젝트에서는 동네 산책길을 직접 걸어 보고 처음 방문한 사람도 쉽게 따라갈 수 있는 지도를 만듭니다. 갈림길과 계단, 쉬어 갈 수 있는 장소를 사진과 함께 기록합니다.",
  "팀원들은 각자 맡은 구간의 기록을 공유하고, 매주 모여 설명이 빠진 곳과 사진을 다시 찍어야 할 곳을 확인합니다. 한 번도 걸어 보지 않은 사람이 읽고 길을 찾을 수 있는지 함께 점검합니다.",
].join("\n\n");
const longDescription = (guideParagraphs + "\n\n").repeat(50).slice(0, 4999) + ".";

function userId(number) {
  return `0f5c5b12-e7b2-44ed-91bf-${String(number).padStart(12, "0")}`;
}

function projectId(number) {
  return `2d16b3ae-8903-4de7-a99a-${String(number).padStart(12, "0")}`;
}

const projectDetails = [
  { title: "스터디 모집 보드", description: "주제별 스터디를 만들고 함께 공부할 팀원을 모집합니다.", recruitmentTarget: 5 },
  { title: "스터디 출석 기록", description: "모임별 출석과 지난 참여 기록을 달력으로 확인합니다.", recruitmentTarget: 2 },
  {
    title: "스터디 회고 노트",
    description: "매주 배운 내용과 다음 주 목표를 팀원들과 정리합니다.",
    recruitmentEndDate: projectDate(-1),
    projectStartDate: projectDate(0),
    projectEndDate: projectDate(14),
  },
  {
    title: "동네 주민이 직접 추천한 산책길과 작은 공원, 쉬어 가기 좋은 벤치와 계절마다 달라지는 풍경을 사진과 이야기로 기록해 처음 온 사람도 쉽게 따라 걸을 수 있도록 안내하는 지도 제작",
    description: longDescription,
    recruitmentTarget: 100,
    collaborationLinks: [
      { title: "산책길 조사 기록과 지도 제작 진행 상황을 함께 확인하는 문서", url: "https://example.test/trail/notes" },
      { title: "지도 시안", url: "https://example.test/trail/design" },
      { title: "작업 목록", url: "https://example.test/trail/tasks" },
      { title: "회의 기록", url: "https://example.test/trail/meetings" },
    ],
    recruitmentEndDate: projectDate(7),
    projectStartDate: projectDate(8),
    projectEndDate: projectDate(28),
  },
  {
    title: "독서기록과추천도서목록".repeat(10).slice(0, 100),
    description: "읽은 책과 감상을 기록하고 읽을 책을 목록에 추가합니다.",
    recruitmentEndDate: projectDate(0),
  },
  {
    title: "과제 알림 도구",
    description: "제출 일정과 남은 과제를 모아 마감일 순서대로 살펴봅니다.",
    recruitmentTarget: 2,
    recruitmentEndDate: projectDate(1),
    collaborationLinks: [{ title: "과제 일정표", url: "https://example.test/tasks/calendar" }],
  },
  { title: "점심 메뉴 투표", description: "함께 먹을 점심 메뉴 후보를 모으고 팀원들의 투표를 받습니다.", recruitmentTarget: 5 },
  {
    title: "여행 일정 공유",
    description: "여행 날짜별 일정과 방문할 장소를 일행과 공유합니다.",
    recruitmentTarget: 5,
    recruitmentEndDate: projectDate(7),
    recruitmentClosedAt: seedNow,
  },
  { title: "습관 기록 도구", description: "반복할 습관을 정하고 날짜마다 실천 결과를 기록합니다." },
  { title: "일정", description: "일정을 같이 기록해" },
  {
    title: "하루 운동 기록",
    description: "하루 동안 운동 종류와 시간을 기록하고 결과를 공유합니다.",
    projectStartDate: projectDate(3),
    projectEndDate: projectDate(3),
  },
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
    recruitmentEndDate: projectDate(-15),
    projectStartDate: projectDate(-12),
    projectEndDate: projectDate(-7),
  },
  {
    title: "포트폴리오 체크리스트",
    description: "포트폴리오 준비에 필요한 항목을 정리하고 완료 여부를 표시합니다.",
    ownerId: userId(withdrawnUserNumber + 1),
    lifecycleStatus: "completed",
    recruitmentEndDate: projectDate(7),
  },
  { title: "레시피 검색 도구", description: "집에 있는 재료로 만들 수 있는 요리를 빠르게 찾아봅니다.", lifecycleStatus: "stopped" },
  {
    title: "중고 나눔 게시판",
    description: "동네에서 사용하지 않는 물건을 등록하고 이웃에게 나눕니다.",
    lifecycleStatus: "stopped",
    recruitmentEndDate: projectDate(7),
  },
  ...[
    ["UX 스터디 자료실", "사용자 인터뷰와 화면 개선 사례를 모아 함께 토론합니다."],
    ["ux 설문 분석", "설문 결과를 문항별로 비교하고 개선할 항목을 정리합니다."],
    ["100% 수제 레시피 모음", "직접 조리한 음식의 재료와 조리 과정을 기록합니다."],
    ["100일 식단 기록", "매일 먹은 음식을 기록하고 주 단위로 식단을 돌아봅니다."],
    ["사진_아카이브", "행사 사진에 날짜와 장소를 붙여 쉽게 찾아봅니다."],
    ["사진 아카이브", "가족 사진을 계절과 기념일로 나누어 함께 봅니다."],
    ["도서관 좌석 알림", "도서관의 빈 좌석 정보를 모아 혼잡한 시간대를 확인합니다."],
    ["동네 상점 지도", "우리 동네 상점의 영업 시간과 대표 상품을 소개합니다."],
    ["주간 장보기 계획", "냉장고에 남은 재료를 확인하고 장보기 목록을 작성합니다."],
    ["음악 추천 카드", "친구에게 들려주고 싶은 곡을 짧은 소개와 함께 공유합니다."],
    ["회의 시간 조율", "가능한 시간을 등록하고 팀원이 모두 참여할 날짜를 찾습니다."],
    ["버스 정류장 안내", "정류장 위치와 운행 정보를 한 화면에서 찾아봅니다."],
    ["유기동물 임시 보호 기록", "임시 보호 일정과 동물의 건강 상태를 기록합니다."],
    ["주말 전시 모아보기", "관심 있는 전시와 관람 시간을 한곳에 저장합니다."],
    ["강의 자료 공유함", "수업에서 만든 요약과 예제를 주제별로 공유합니다."],
    ["여행 경비 정산", "지출을 기록하고 여행이 끝난 뒤 각자의 몫을 계산합니다."],
    ["팀 회고 질문집", "팀 상황에 맞는 질문으로 회고를 진행하고 답변을 기록합니다."],
    ["우리 동네 쓰레기 배출 안내", "지역마다 다른 분리배출 날짜와 방법을 찾아봅니다."],
    ["오래된 책 교환 모임", "읽은 책을 소개하고 관심 있는 이웃과 교환합니다."],
    ["동네 공원 이용 기록", "공원의 이용 시간과 편의시설을 정리하고 후기를 공유합니다."],
  ].map(([title, description]) => ({ title, description })),
];

const projects = projectDetails.map((details, index) => {
  // Keep the timestamps tied across both default page boundaries.
  const dayIndex = index === 20 || index === 40 ? index - 1 : index;
  const createdAt = new Date(projectDate(-dayIndex).getTime() - KOREA_OFFSET_MS);
  const revisedAt = Math.min(createdAt.getTime() + 6 * HOUR_MS, seedNow.getTime());
  const updatedAt = details.recruitmentClosedAt ?? (index === 39 ? seedNow : index % 3 === 1 ? new Date(revisedAt) : createdAt);
  return {
    id: projectId(index + 1),
    ownerId: userId((index + 1) % ACTIVE_USER_COUNT + 1),
    lifecycleStatus: "active",
    ...details,
    createdAt,
    updatedAt,
  };
});

const bookmarks = [
  ...Array.from({ length: 7 }, (_, index) => ({
    userId: userId(1),
    projectId: projectId(index + 1),
    // 마지막 두 북마크의 저장 시각을 맞춰 다음 페이지의 UUID 정렬을 확인합니다.
    createdAt: new Date(reactionCreatedAt.getTime() - Math.min(index, 5) * 60_000),
  })),
  { userId: userId(3), projectId: projectId(1), createdAt: reactionCreatedAt },
  ...Array.from({ length: 13 }, (_, index) => ({
    userId: userId(7),
    projectId: projectId(index + 22),
    // Use equal bookmark times across both boundaries of the default six-item pages.
    createdAt: new Date(reactionCreatedAt.getTime() - (index - Number(index >= 6) - Number(index >= 12)) * 60_000),
  })),
];

const likes = [
  { projectNumber: 1, userNumbers: [1, 3, 4, withdrawnUserNumber] },
  { projectNumber: 8, userNumbers: [1, 2] },
  { projectNumber: 20, userNumbers: [2, 5, 8] },
  { projectNumber: 21, userNumbers: [3, 5, 8] },
  { projectNumber: 23, userNumbers: [5] },
  { projectNumber: 40, userNumbers: [2, 3, 5] },
  { projectNumber: 41, userNumbers: [2, 4, 8] },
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
      nickname: number === 7 ? "하늘" : number === 8 ? "프로젝트".repeat(5) : `유저${number}`,
      email: `${loginId}@example.test`,
      passwordHash: await hashPassword(TEST_PASSWORD),
      ...(number === 7 && { bio: "주말마다 동네를 걸으며 길과 풍경을 기록합니다." }),
      ...(number === 8 && { bio: longDescription.slice(0, 499) + ".", portfolioUrl: "https://example.test/user08" }),
      createdAt: usersCreatedAt,
    };
  }));
  users.push({
    id: userId(withdrawnUserNumber),
    nickname: "탈퇴유저",
    status: "WITHDRAWN",
    createdAt: usersCreatedAt,
    withdrawnAt: seedNow,
  }, {
    id: userId(withdrawnUserNumber + 1),
    nickname: "탈퇴공고주",
    bio: "프로젝트 진행 기록을 정리합니다.",
    portfolioUrl: "https://example.test/former-owner",
    status: "WITHDRAWN",
    createdAt: usersCreatedAt,
    withdrawnAt: seedNow,
  });

  const techStackSelections = [
    ["React"],
    ["TypeScript"],
    ["React", "TypeScript"],
    [],
    ["React", "TypeScript", "Vite"],
    ["Next.js", "TypeScript", "PostgreSQL"],
    ["Node.js", "Express", "PostgreSQL", "Docker"],
    ["Python", "FastAPI"],
    ["React", "TypeScript", "Node.js", "Express", "PostgreSQL"],
    ["React", "TypeScript", "Next.js", "Tailwind CSS", "Node.js", "Express", "PostgreSQL", "Redis", "Docker", "GitHub Actions"],
  ];
  const additionalMembers = new Map([
    [projectId(2), [1, 2]], // 목표 인원 도달
    [projectId(6), [1, 2, 3]], // 목표 인원 초과
    [projectId(7), [1, 2]], // 일부 모집
    [projectId(8), [3, 4]], // 수동 모집 마감
  ]);
  const memberships = projects.flatMap(({ id, ownerId, createdAt }) => [
    { projectId: id, userId: ownerId, joinedAt: createdAt },
    ...(additionalMembers.get(id) ?? []).map((number) => ({
      projectId: id,
      userId: userId(number),
      joinedAt: seedNow,
    })),
  ]);

  const featuredProjectSelections = [
    { userNumber: 2, repositories: [{ name: "study-board", language: "JavaScript" }] },
    {
      userNumber: 3,
      repositories: [
        { name: "attendance-tracker", language: "TypeScript" },
        { name: "shared-calendar", language: "JavaScript" },
        { name: "study-notes" },
      ],
    },
    { userNumber: 4, repositories: [] },
    {
      userNumber: 5,
      repositories: [
        { name: "expired-verification", verificationExpired: true },
        { name: "unavailable-repository", unavailable: true },
      ],
    },
  ];
  const githubAccounts = featuredProjectSelections.map(({ userNumber }) => ({
    id: `741548c8-ebf6-4e64-a2a5-${String(userNumber).padStart(12, "0")}`,
    userId: userId(userNumber),
    provider: "GITHUB",
    providerUserId: `seed-github-user-${userNumber}`,
    providerLogin: `pjoin-seed-user${userNumber}`,
    status: "CONNECTED",
    connectedAt: seedNow,
  }));
  const githubRepositories = featuredProjectSelections.flatMap(({ repositories }, accountIndex) => {
    const { id: accountId, providerLogin } = githubAccounts[accountIndex];
    return repositories.map(({ name, language, verificationExpired, unavailable }, position) => ({
      accountId,
      repositoryId: `seed-${name}`,
      position,
      name,
      url: `https://github.com/${providerLogin}/${name}`,
      language,
      lastVerifiedAt: verificationExpired ? new Date(seedNow.getTime() - 25 * HOUR_MS) : seedNow,
      nextCheckAt: projectDate(30),
      unavailableAt: unavailable ? seedNow : null,
    }));
  });

  const { tableCount, inserted } = await prisma.$transaction(async (tx) => {
    const requiredNames = [...new Set(techStackSelections.flat())];
    const techStacks = await tx.techStack.findMany({
      where: { name: { in: requiredNames } },
      select: { id: true, name: true },
    });
    const idsByName = new Map(techStacks.map(({ id, name }) => [name, id]));
    const missingNames = requiredNames.filter((name) => !idsByName.has(name));
    if (missingNames.length > 0) {
      throw new Error(`기술 스택 시드를 먼저 실행해 주세요. 누락된 기술 스택: ${missingNames.join(", ")}`);
    }
    const projectTechStacks = projects.flatMap(({ id }, index) =>
      techStackSelections[index % techStackSelections.length].map((name, displayOrder) => ({
        projectId: id,
        techStackId: idsByName.get(name),
        displayOrder,
      })),
    );

    const tables = await tx.$queryRaw`
      SELECT format('%I.%I', schemaname, tablename) AS identifier
      FROM pg_catalog.pg_tables
      WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'tech_stacks')
      ORDER BY tablename
    `;
    if (tables.length === 0) {
      throw new Error("초기화할 앱 테이블이 없습니다. 먼저 마이그레이션을 적용해 주세요.");
    }
    // PostgreSQL quotes each identifier. RESTRICT keeps the truncate within this table list.
    const identifiers = tables.map(({ identifier }) => identifier).join(", ");
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${identifiers} RESTART IDENTITY RESTRICT`);

    const userRows = await tx.user.createMany({ data: users });
    const githubAccountRows = await tx.userExternalAccount.createMany({ data: githubAccounts });
    const githubRepositoryRows = await tx.gitHubRepository.createMany({ data: githubRepositories });
    const projectRows = await tx.project.createMany({ data: projects });
    const projectTechStackRows = await tx.projectTechStack.createMany({ data: projectTechStacks });
    const memberRows = await tx.projectMember.createMany({ data: memberships });
    const bookmarkRows = await tx.bookmark.createMany({ data: bookmarks });
    const likeRows = await tx.like.createMany({ data: likes });

    return {
      tableCount: tables.length,
      inserted: {
        users: userRows.count,
        githubAccounts: githubAccountRows.count,
        githubRepositories: githubRepositoryRows.count,
        projects: projectRows.count,
        projectTechStacks: projectTechStackRows.count,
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
