const dashboardMockProjects = [
  {
    id: "00000000-0000-4000-8000-000000000101",
    tab: "participating",
    title: "팀 협업 플랫폼",
    description: "팀원이 진행 상황과 할 일을 한곳에서 공유하는 협업 플랫폼",
    recruitmentDaysLeft: 7,
    status: "participating",
  },
  {
    id: "00000000-0000-4000-8000-000000000102",
    tab: "participating",
    title: "오픈소스 첫 기여",
    description: "처음 참여하는 개발자가 함께 오픈소스에 기여하는 프로젝트",
    recruitmentDaysLeft: 0,
    status: "approved",
  },
  {
    id: "00000000-0000-4000-8000-000000000107",
    tab: "participating",
    title: "완료된 도서관 좌석 안내 프로젝트",
    description: "빈 좌석과 이용 가능 시간을 알려주는 도서관 안내 서비스",
    recruitmentDaysLeft: 7,
    lifecycleStatus: "completed",
    status: "participating",
  },
  {
    id: "00000000-0000-4000-8000-000000000112",
    tab: "participating",
    title: "공동 작업실 예약 도구",
    description: "팀별로 작업실 이용 시간을 예약하고 일정을 공유하는 서비스",
    recruitmentDaysLeft: 1,
    status: "approved",
  },
  {
    id: "00000000-0000-4000-8000-000000000103",
    tab: "applications",
    title: "AI 일정 도우미",
    description: "팀 일정을 정리하고 회의 시간을 조율하는 도구",
    recruitmentDaysLeft: 3,
    status: "pending",
  },
  {
    id: "00000000-0000-4000-8000-000000000104",
    tab: "applications",
    title: "동네 책 교환 지도",
    description: "이웃과 읽은 책을 교환할 수 있는 서비스",
    recruitmentDaysLeft: -1,
    status: "rejected",
  },
  {
    id: "00000000-0000-4000-8000-000000000113",
    tab: "applications",
    title: "지역 전시 아카이브",
    description: "작은 전시 공간의 일정과 지난 전시를 모아 볼 수 있는 서비스",
    recruitmentDaysLeft: -2,
    status: "pending",
  },
  {
    id: "00000000-0000-4000-8000-000000000105",
    tab: "applications",
    title: "스터디 기록장",
    description: "학습 시간과 회고를 함께 기록하는 서비스",
    recruitmentDaysLeft: null,
    status: "cancelled",
  },
  {
    id: "00000000-0000-4000-8000-000000000108",
    tab: "applications",
    title: "중단된 지역 행사 알림 프로젝트",
    description: "동네에서 열리는 행사와 모집 일정을 한곳에 모으는 서비스",
    recruitmentDaysLeft: 14,
    lifecycleStatus: "stopped",
    status: "cancelled",
  },
  {
    id: "00000000-0000-4000-8000-000000000106",
    tab: "bookmarks",
    title: "캠퍼스 분실물 지도",
    description: "캠퍼스에서 잃어버린 물건과 발견한 장소를 공유하는 지도",
    recruitmentDaysLeft: 7,
    status: "bookmarked",
  },
  {
    id: "00000000-0000-4000-8000-000000000109",
    tab: "bookmarks",
    title: "동네 운동 모임 캘린더",
    description: "가까운 곳에서 열리는 운동 모임의 시간과 장소를 확인하는 서비스",
    recruitmentDaysLeft: 0,
    status: "bookmarked",
  },
  {
    id: "00000000-0000-4000-8000-000000000110",
    tab: "bookmarks",
    title: "주말 지역 봉사활동과 참여 가능한 이웃 모임을 한눈에 찾는 커뮤니티 지도",
    description: "관심 분야, 이동 가능 거리, 참여 가능한 요일에 맞춰 봉사활동과 이웃 모임을 찾고 진행 일정과 참여자 안내를 한 화면에서 확인할 수 있는 서비스",
    recruitmentDaysLeft: 1,
    status: "bookmarked",
  },
  {
    id: "00000000-0000-4000-8000-000000000111",
    tab: "bookmarks",
    title: "오픈소스 번역 모임",
    description: "기술 문서를 한국어로 번역하고 함께 검토하는 모임",
    recruitmentDaysLeft: null,
    status: "bookmarked",
  },
];

export function getDashboardMockProjects(today) {
  return dashboardMockProjects.map(({ recruitmentDaysLeft, lifecycleStatus = "active", ...project }) => {
    const deadline = recruitmentDaysLeft === null ? null : new Date(today);
    if (deadline) deadline.setUTCDate(deadline.getUTCDate() + recruitmentDaysLeft);

    return {
      ...project,
      lifecycleStatus,
      recruitmentEndDate: deadline?.toISOString().slice(0, 10) ?? null,
    };
  });
}
