import { hashPassword } from "../src/auth/password.js";
import { prisma } from "../src/db/client.js";
import { requireLocalSeedDatabase, resetSeedTables } from "./seed-reset.js";

const profiles = [
  [
    "booktrail",
    "책방지기",
    "망원동에서 독립출판물을 모아요. 주말엔 일부러 골목을 돌아와 책방 한 곳을 들릅니다. 책을 사지 못한 날에도 직원이 추천한 제목과 가게에서 들은 이야기는 수첩에 적어 둬요.\n\n지도 프로젝트에서는 장소 제보를 정리하고, 처음 온 사람이 헤매기 쉬운 길을 직접 확인합니다. 서점의 매력을 별점 하나로 설명하기는 어려워서, 사람마다 기억에 남은 장면을 한 문장씩 붙이는 방식을 실험 중입니다.",
    "https://example.test/booktrail",
  ],
  ["greenpen", "초록연필", "프로덕트 디자이너. 접근성·지도 UX·재사용 가능한 컴포넌트에 관심이 있습니다.", "https://example.test/greenpen/work"],
  ["logcollector", "로그수집가", "SQL과 Python을 씁니다. 요즘은 공공데이터가 언제 갱신됐는지 추적하는 중."],
  ["dawnwalk", "새벽산책", "첫차 시간에 나가서 7km쯤 걷습니다. 가파른 계단 없는 길 제보 환영!"],
  [
    "harin",
    "윤하린",
    "주중엔 중학생에게 코딩을 가르치고, 일요일엔 동네 전시를 봅니다. 설명을 만들 때는 처음 배우는 사람이 어디서 막히는지부터 궁금해합니다.\n\n요즘 수업에서는 학생들이 만든 질문을 모아 다음 주 복습에 씁니다. 누군가 익숙한 설명을 다른 방식으로 이해하게 되는 순간이 좋아서, 수업 자료와 접근성 개선 작업을 함께 할 팀을 찾고 있어요.",
    "https://example.test/harin/teaching",
  ],
  ["bugcatcher", "버그잡이", "QA 3년 차 · 재현 영상부터 남기는 타입"],
  ["jiho", "박지호", "공연기획 일을 합니다. 개발은 독학 중이라 API 문서 읽는 속도는 아직 느려요."],
  ["slowcoffee", "느린커피", "라떼 한 잔 내리는 동안 할 수 있는 일을 하나씩.", "https://example.test/slowcoffee"],
  ["filmroll", "필름한롤", "35mm 컬러 필름. 동네 공연 사진과 오래된 간판을 찍습니다."],
  ["paperplane", "종이비행기", null],
  ["sundaychef", "일요일셰프", "냉장고 속 양배추 한 통을 일주일 만에 비우는 법을 연구합니다. 요리보다 장보기가 더 재밌어요."],
  ["mintnote", "민트노트", "책에서 밑줄 친 문장을 다시 읽고, 필요한 건 작은 카드로 만들어 둡니다."],
];

const featuredByUser = [
  ["booktrail", [
    ["neighborhood-bookshops", "동네 독립서점 지도와 제보 폼", "TypeScript"],
    ["book-fair-calendar", "독립출판 행사 달력", "JavaScript"],
    ["reading-log", "읽고 나서 한 줄을 남기는 기록장", "TypeScript"],
  ]],
  ["greenpen", [["trail-ui-kit", "지도와 보행 안내에 쓰는 UI 컴포넌트", "TypeScript"]]],
  ["logcollector", [["library-data-check", "도서관 좌석 데이터의 누락·갱신 시각 확인", "Python"]]],
  ["filmroll", [["film-roll-index", "촬영 장소와 필름 정보를 정리한 작은 아카이브", "JavaScript"]]],
];

const projectFixtures = [
  [
    "동네책방 지도",
    "지난 겨울, 지도 앱에는 영업 중이라고 나온 책방을 찾아갔다가 닫힌 문 앞에서 한참을 서 있었어요. 며칠 뒤 다시 찾아가 보니 그날은 독립출판 워크숍 때문에 일찍 닫았다고 하더라고요. 그때부터 친구들과 책방의 운영 시간뿐 아니라 행사와 휴점 소식까지 함께 적는 지도를 만들기 시작했습니다.\n\n첫 공개 범위는 마포와 서대문입니다. 가게마다 방문 노트와 출입구 사진을 한두 장씩 붙이고, 정보가 마지막으로 확인된 날짜를 보여 줍니다. 추천 순위는 정하지 않고 휠체어 접근 여부, 낭독회 일정, 앉아서 책을 볼 수 있는 자리처럼 방문 전에 알고 싶은 정보를 찾기 쉽게 정리하고 있어요.\n\n현재는 장소 제보 화면과 모바일 지도의 검색을 다듬고 있습니다. 한 달에 두 번 주말에 만나 현장을 걸어 보고, 평일에는 채팅으로 짧게 의견을 주고받는 방식으로 운영합니다. 동네에 자주 가는 책방이 있거나 지도 UI에 관심 있으면 편하게 참여해 주세요.",
    ["React", "TypeScript", "PostgreSQL"],
  ],
  ["우리 동네 산책 코스", "저녁 8시, 운동화 신고 나갔다가 가로등 없는 길에서 되돌아온 적 있나요? 합정역 근처 30분 코스 세 곳을 직접 걸어 봤어요. 다음엔 계단과 경사 정보를 붙입니다.", ["Next.js", "TypeScript"]],
  [
    "스터디 출석 도우미",
    "스터디 운영을 맡고 나서 가장 자주 한 일은 단톡방 위로 스크롤해서 누가 다음 주에 못 온다고 했는지 찾는 일이었어요. 출석과 결석 사유를 한곳에 남기고, 참석자가 자기 기록을 바로 확인할 수 있는 작은 도구를 만들고 있습니다.\n\n지금은 주간 회차를 열고 링크를 공유하면 참여자가 직접 출석을 남길 수 있습니다. 운영자 화면에서는 연속 결석과 이전 회차 기록을 확인해요. 다음 달에는 스터디 두 곳에서 실제로 써 보고, 지각을 어떻게 표기할지와 휴강이 집계에 섞이는 문제를 먼저 해결할 예정입니다.",
    ["React", "TypeScript", "Express"],
  ],
  ["냉장고 비우는 날", "양배추 반 통, 달걀 두 개, 애매하게 남은 치즈. 오늘은 이걸로 뭐 먹지? 냉장고 속 재료로 만들 수 있는 한 끼를 찾아요.", ["Vue.js", "FastAPI"]],
  ["퇴근 후 전시 산책", "평일 저녁 전시만 모았습니다. 마지막 입장 시각과 지하철역에서 걸리는 시간을 한눈에 비교할 수 있어요.", ["Next.js", "PostgreSQL"]],
  ["동네 운동 메이트", "토요일 8시 러닝, 일요일 4시 배드민턴. 기록이나 실력에 부담 없이 공원에서 만나 가볍게 운동하는 모임을 찾습니다.", ["Flutter", "Firebase"]],
  ["회의 끝나면 한 줄", "“지난 회의에서 누가 맡기로 했죠?”라는 질문에서 시작했어요. 회의가 끝날 때 결정 한 줄과 담당자만 남깁니다. 다음 회의에서 지난 결정을 바로 꺼내 볼 수 있게 검색도 붙였습니다.", ["React", "TypeScript", "Redis"]],
  ["다시 보는 필름", "현상소에서 받은 사진을 친구들에게 보냈더니 다들 어디서 찍었는지 기억을 못 하더라고요. 사진에 가게 이름, 산책길, 그날의 짧은 메모를 남기는 앨범을 만들고 있습니다.", ["Next.js", "TypeScript", "PostgreSQL"]],
  ["작은 공연 달력", "인스타그램 스토리를 놓치면 공연이 있었는지도 모르고 지나가요. 홍대·합정의 작은 공연장부터 날짜, 티켓 가격, 예매처를 한 페이지에 담습니다.", ["React", "Node.js", "PostgreSQL"]],
  ["도서관 빈자리", "목표는 길을 나서기 전에 빈자리가 있는 열람실을 고르는 것. 시립 도서관 세 곳부터 시작하고, 좌석 숫자 옆에 마지막 갱신 시각을 함께 보여 줍니다.", ["Python", "FastAPI", "React"]],
  ["반려동물 돌봄 일지", "누가 산책시켰지? 약은 먹였나? 현관에 붙이던 체크표를 가족 모두 볼 수 있게 옮겼어요.", ["React Native", "TypeScript", "Firebase"]],
  ["공동 장보기 메모", "이번 주에 우유가 세 통이나 생겼습니다. 이제 장보러 먼저 간 사람이 목록에 체크하면 나머지도 바로 볼 수 있어요.", ["Vue.js", "TypeScript", "Firebase"]],
  ["동아리 소식함", "동아리 공지와 주요 일정을 모아 보여 줍니다. 새로 가입한 사람도 지난 공지를 쉽게 찾아볼 수 있어요.", ["React", "Vite", "Express"]],
  ["느린 여행 계획표", "제주에서 나흘을 보내는데 일정표가 스물일곱 줄이었어요. 하루 두세 곳과 빈 오후 하나를 남기는 여행표를 동행과 함께 작성합니다.", ["Next.js", "TypeScript"]],
  ["강의 복습 카드", "오늘 수업에서 제일 헷갈린 개념 하나를 질문으로 저장하세요. 다음 복습 때 틀렸던 카드부터 다시 만납니다.", ["React", "Python"]],
  ["한 달 가계부", "가계부를 매일 쓰다가 포기한 사람을 위한 월말 정리 화면. 식비·교통비·고정비만 먼저 입력해도 한 달 지출 흐름을 볼 수 있습니다.", ["React", "TypeScript", "PostgreSQL"]],
  ["비 오는 날의 지도", "비를 피할 수 있는 통로와 지하 연결로를 지도에 표시합니다. 점심시간 도보 이동이 많은 업무 지역부터 기록하고 있어요.", ["Vue.js", "FastAPI"]],
  ["오픈소스 첫 기여 안내서", "첫 PR을 여는 데 한 달 걸렸다는 다섯 명의 경험담을 모았어요. 이슈 고르기, 수정 범위 좁히기, 리뷰에 답하기를 실제 사례로 풀었습니다.", ["Next.js", "TypeScript"]],
  ["점심 후보 셋", "“아무거나”한테 메뉴 결정을 맡기지 마세요. 회사 근처 세 곳에 투표하고, 지난주에 갔던 식당은 이번 후보에서 잠시 뺍니다.", ["React", "Express", "Redis"]],
  ["우리 동네 분리배출 안내", "이사 온 주민이 요일별 배출 방법을 쉽게 찾도록 안내합니다. 자주 묻는 품목부터 정리해서 운영한 프로젝트입니다.", ["Next.js", "PostgreSQL"]],
  ["주말 책 교환 모임", "읽은 책을 가져와 다른 사람의 책과 바꾸는 모임을 준비합니다. 신청 인원과 당일 교환 목록을 한곳에서 관리해요.", ["React", "TypeScript"]],
  ["보드게임 모임 기록", "지난 모임 한 줄 기록과 다음에 할 게임 투표.", ["Vue.js", "PostgreSQL"]],
  ["공원 작은 행사 안내", "돗자리는 어디에 펴야 하고, 비가 오면 행사는 어디로 옮길까요? 지난 플리마켓에서 자주 받은 질문을 모아 행사 지도 옆에 붙였습니다.", ["React", "TypeScript", "Firebase"]],
  ["동네 상점 영업시간", "검색 결과와 실제 영업시간이 다른 곳을 주민이 알려주는 지도입니다. 두 지역에서 시범 운영을 마쳤습니다.", ["Next.js", "FastAPI", "PostgreSQL"]],
];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const now = new Date();
const koreanToday = new Date(now.getTime() + 9 * HOUR_MS).toISOString().slice(0, 10);

function dayOffset(days) {
  return new Date(Date.parse(koreanToday) + days * DAY_MS);
}

function demoId(prefix, index) {
  return `${prefix}-1a52-42df-a857-${String(index + 1).padStart(12, "0")}`;
}

async function seedDemo() {
  requireLocalSeedDatabase();

  const users = await Promise.all(profiles.map(async ([loginId, nickname, bio, portfolioUrl], index) => ({
    id: demoId("8d123df0", index),
    loginId,
    nickname,
    bio,
    portfolioUrl: portfolioUrl ?? null,
    email: `${loginId}@example.test`,
    passwordHash: await hashPassword("00000000"),
    createdAt: dayOffset(-70),
  })));
  const withdrawnUsers = ["초판수집", "저녁구름"].map((nickname, index) => ({
    id: demoId("0be143d9", index),
    nickname,
    status: "WITHDRAWN",
    withdrawnAt: dayOffset(-4 - index),
    createdAt: dayOffset(-70),
  }));
  const githubAccounts = featuredByUser.map(([loginId], index) => ({
    id: demoId("ce320816", index),
    userId: users.find((user) => user.loginId === loginId).id,
    provider: "GITHUB",
    providerUserId: `demo-${loginId}`,
    providerLogin: `pjoin-demo-${loginId}`,
    status: "CONNECTED",
    connectedAt: now,
  }));
  const githubRepositories = featuredByUser.flatMap(([, repositories], index) => {
    const account = githubAccounts[index];
    return repositories.map(([name, description, language], position) => ({
      accountId: account.id,
      repositoryId: `demo-${name}`,
      position,
      name,
      description,
      language,
      url: `https://github.com/${account.providerLogin}/${name}`,
      lastVerifiedAt: now,
      nextCheckAt: dayOffset(30),
    }));
  });
  const projects = projectFixtures.map(([title, description], index) => {
    const createdAt = new Date(now.getTime() - (index + 1) * 32 * HOUR_MS);
    const completed = index === 17 || index === 19 || index === 22 || index === 23;
    const pastDeadline = index >= 14;
    return {
      id: demoId("bc980f1a", index),
      ownerId: index === 17 ? withdrawnUsers[0].id : users[index % users.length].id,
      title,
      description,
      recruitmentTarget: index === 0 ? 4 : 2 + index % 5,
      recruitmentEndDate: index % 7 === 0 && !pastDeadline
        ? null
        : dayOffset(pastDeadline ? -3 - index % 5 : 2 + index % 8),
      projectStartDate: dayOffset(pastDeadline ? -2 - index % 5 : 11),
      projectEndDate: dayOffset(completed ? -1 : 39),
      lifecycleStatus: completed ? "completed" : "active",
      createdAt,
      updatedAt: new Date(createdAt.getTime() + index % 4 * 4 * HOUR_MS),
    };
  });
  const memberships = projects.flatMap((project, index) => {
    const memberCount = index === 0 ? 2 : Math.min(index % 5, project.recruitmentTarget);
    return [
      { projectId: project.id, userId: project.ownerId, joinedAt: project.createdAt },
      ...Array.from({ length: memberCount }, (_, memberIndex) => ({
        projectId: project.id,
        userId: users[(index + memberIndex + 1) % users.length].id,
        joinedAt: new Date(project.createdAt.getTime() + (memberIndex + 1) * HOUR_MS),
      })),
    ];
  });
  memberships.push({ projectId: projects[1].id, userId: users[0].id, joinedAt: now });

  const likes = projects.flatMap((project, index) =>
    Array.from({ length: index === 0 ? 3 : (index * 7) % 10 }, (_, likeIndex) => ({
      projectId: project.id,
      userId: users[(index + likeIndex + 1) % users.length].id,
      createdAt: now,
    })),
  );
  likes.push({
    projectId: projects[8].id,
    userId: withdrawnUsers[1].id,
    createdAt: dayOffset(-8),
  });
  const bookmarks = [
    ...[1, 2, 4, 7].map((index) => ({ projectId: projects[index].id, userId: users[0].id, createdAt: now })),
    ...projects.slice(0, 12).map((project, index) => ({
      projectId: project.id,
      userId: users[(index + 2) % users.length].id,
      createdAt: now,
    })),
  ];

  await prisma.$transaction(async (tx) => {
    const requiredNames = [...new Set(projectFixtures.flatMap(([, , names]) => names))];
    const stacks = await tx.techStack.findMany({
      where: { name: { in: requiredNames } },
      select: { id: true, name: true },
    });
    const idsByName = new Map(stacks.map(({ id, name }) => [name, id]));
    const missingNames = requiredNames.filter((name) => !idsByName.has(name));
    if (missingNames.length > 0) {
      throw new Error(`기술 스택 시드를 먼저 실행해 주세요. 누락된 기술 스택: ${missingNames.join(", ")}`);
    }
    const projectTechStacks = projectFixtures.flatMap(([, , names], index) =>
      names.map((name, displayOrder) => ({
        projectId: projects[index].id,
        techStackId: idsByName.get(name),
        displayOrder,
      })),
    );

    await resetSeedTables(tx);
    await tx.user.createMany({ data: [...users, ...withdrawnUsers] });
    await tx.userExternalAccount.createMany({ data: githubAccounts });
    await tx.gitHubRepository.createMany({ data: githubRepositories });
    await tx.project.createMany({ data: projects });
    await tx.projectTechStack.createMany({ data: projectTechStacks });
    await tx.projectMember.createMany({ data: memberships });
    await tx.bookmark.createMany({ data: bookmarks });
    await tx.like.createMany({ data: likes });
  }, { isolationLevel: "Serializable" });

  console.log(`시연 데이터 등록 완료. 사용자 ${users.length + withdrawnUsers.length}명, 프로젝트 ${projects.length}건`);
  console.log("시연 로그인 ID: booktrail");
}

try {
  await seedDemo();
} finally {
  await prisma.$disconnect();
}
