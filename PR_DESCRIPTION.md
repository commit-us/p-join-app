# 실시간 채팅 이벤트 전달 구축 및 지원자·프로젝트·알림 UI 개선

## 변경 목적

채팅의 5초 주기 수신 갱신을 SSE 이벤트 기반 갱신으로 전환하고, 메시지 저장과 이벤트 발행 사이의 유실을 다루기 위해 PostgreSQL Outbox → Debezium CDC → Kafka → SSE 전달 경로를 추가합니다. 지원자 관리, 프로젝트 설정, 알림센터와 공통 헤더·필터 UI도 개선합니다.

## 비교 기준

- 대상 브랜치: `main`
- 작업 브랜치: `feat/header-dropdown-ui`
- 본문 작성 시 로컬 `origin/main`: `f4d180a` (PR #149 병합)
- GitHub DNS 조회 실패로 최신 원격 main을 가져오지 못했습니다. 아래 내용은 해당 로컬 기준과 작업 브랜치의 전체 차이이며, 업로드 전 `git fetch origin main` 후 최신 비교를 확인해야 합니다.
- 이 문서는 이전 네 개 커밋과 이번 작업을 모두 포함합니다. 채팅 전체 기능이 이번 PR에서 처음 만들어진 것으로 기술하지 않고, 기준 main에 대한 추가·변경 사항을 기술합니다.

## 1. 채팅 수신 및 이벤트 전달

- 인증된 사용자별 SSE 엔드포인트 `/api/me/chats/events`를 추가합니다.
- 메시지 생성, 읽음 위치 갱신, 대화 종료 이벤트가 브라우저의 최신 메시지 조회를 유도합니다.
- SSE는 본문을 전달하지 않고 변경 신호만 전달합니다. 실제 메시지는 기존 권한 검사를 거치는 REST API에서 조회합니다.
- EventSource 자동 재연결 및 연결 성공 시 재조회, 탭이 다시 보일 때 재조회, 요청 도중 도착한 이벤트의 후속 재조회를 추가합니다.
- 채팅창을 닫았을 때도 SSE로 안 읽은 수를 갱신합니다. 기존 세션·안 읽은 수 점검은 유지합니다.
- SSE 지원 클라이언트의 메시지 보정 조회 간격은 30초이며, SSE 구독 인터페이스가 없는 클라이언트는 기존 5초 조회를 사용합니다.
- SSE heartbeat, 주기적 연결 종료와 재인증, 연결 종료 시 리스너 해제, 느린 클라이언트 연결 종료 처리를 추가합니다.
- 발신자의 다른 연결도 메시지 생성 이벤트를 받습니다. 화면에서는 메시지 ID로 병합합니다.
- 공통 말풍선 아이콘을 적용하고 채팅 헤더의 내부 대화방 ID 표시를 제거합니다.
- 프로젝트별 안 읽은 수 조회 옵션을 API·클라이언트에 추가하고, 대화 전체를 가져오는 대신 지원 채팅·문의 채팅 집계 SQL 두 개로 계산합니다.

## 2. Transactional Outbox·CDC·Kafka·DLQ

- `outbox_events`, `chat_event_receipts` Prisma 모델과 `20261215090000_chat_outbox` 마이그레이션을 추가합니다.
- Kafka 모드에서 메시지/읽음/종료 처리와 Outbox INSERT를 동일한 Prisma 트랜잭션 클라이언트로 실행합니다. Outbox 기록 실패 시 업무 트랜잭션도 실패합니다.
- 이벤트에는 eventId, schemaVersion, 대화 식별자, 수신 대상과 메시지 식별자 등을 담고 채팅 본문은 넣지 않습니다.
- PostgreSQL logical replication 설정 및 Outbox 테이블만 캡처하는 Debezium Event Router 커넥터 설정을 추가합니다.
- `chat.message.created` 토픽에 지원·문의 메시지 생성, 읽음, 종료 이벤트를 전달하고 대화 ID를 파티션 키로 사용합니다.
- KafkaJS 소비자가 각 API 노드의 로컬 SSE 연결에 변경 신호를 전달합니다.
- 여러 SSE API 노드에 이벤트가 전달되도록 인스턴스별 독립 소비자 그룹을 사용합니다. `CHAT_SSE_INSTANCE_ID`는 노드별로 고유하고 안정적인 값이어야 합니다.
- 소비자별 eventId 처리 기록으로 재전달 이벤트를 중복 처리하지 않도록 합니다. 알림 후 기록 사이에 장애가 발생하면 갱신 신호가 반복될 수 있으므로 exactly-once를 주장하지 않습니다.
- 소비자 처리를 최대 3회 시도하고, 실패하면 소비자별 DLQ에 원본 토픽·파티션·offset과 실패 메타데이터를 발행합니다.
- 처리 성공 또는 DLQ 발행 성공 후에만 다음 offset을 수동 커밋합니다. DLQ 발행 실패 시 원본 offset을 커밋하지 않습니다.
- Kafka 모드에서는 API가 메시지 생성 신호를 직접 로컬 발행하지 않고 Kafka 소비 경로를 사용합니다.
- Kafka 모드 미설정 시 단일 API 프로세스의 로컬 SSE 모드를 사용할 수 있습니다. Outbox/Kafka 보장은 Kafka 모드에 해당합니다.

## 3. 실행 설정·문서·의존성

- KafkaJS 의존성과 lockfile 항목을 추가합니다.
- `docker-compose.chat.yml`에 로컬 Kafka·Debezium 및 PostgreSQL WAL 설정을 추가합니다.
- `infra/chat/connector.json` 및 커넥터 등록 스크립트를 추가합니다.
- 루트 package scripts에 `dev:chat`, `chat:setup`, `chat:status`, `chat:stop`을 추가합니다.
- `dev:chat`은 로컬 DB 대상 확인 → 컨테이너 시작 → 마이그레이션 → Prisma 생성 → Connect 대기 → 커넥터 등록·RUNNING 확인 → Kafka 모드 API·웹 실행을 수행합니다.
- `.env`를 덮어쓰지 않고, 인프라 준비 도중 실패하면 다음 단계로 진행하지 않습니다.
- 로컬 실행, 장애 복구, 소비자 그룹, 보존·운영 주의사항을 `infra/chat/README.md`에 기록합니다.

## 4. 지원자 관리 화면·프로필

- 탭을 전체 / 대기 / 멤버 / 거절로 구성하고, 전체 목록에서는 멤버를 먼저 표시합니다.
- 프로젝트명·모집 상태 및 전체/대기/멤버/안 읽은 메시지 현황을 표시합니다. 지원 집계와 주간 증감 데이터도 응답에 추가합니다.
- 검색창을 프로젝트 탐색 화면과 맞추고 placeholder를 `닉네임으로 검색`으로 변경합니다.
- 최신순/오래된순 정렬과 공통 드롭다운을 적용합니다.
- 지원일·상태·지원 코멘트의 열을 정렬하고, 코멘트는 실제 지원서 내용을 한 줄 말줄임으로 표시합니다.
- 지원 역할 열을 제거하고, 멤버 상태는 파란색·행 배경으로 구분합니다.
- 지원자를 선택하면 전체 지원 코멘트, 소개, 기술 스택, GitHub 대표 프로젝트, 외부 포트폴리오를 보여주는 프로필 다이얼로그를 엽니다.
- 프로필 관련 정보를 API 응답에 포함하고 기술 스택 이름은 묶어서 조회합니다.
- 전체거절은 전체·대기 탭에서 정렬 왼쪽에 표시하며, 대기 지원만 거절합니다. 멤버 추방과 구분되는 확인 문구를 제공합니다.
- 전체거절 알림은 개별 반복 생성 대신 createMany로 처리합니다.
- 승인 버튼은 검정 바탕·흰 글씨, 추방은 빨간 바탕·흰 글씨, 거절·전체거절은 프로젝트 삭제와 같은 붉은 윤곽선 스타일을 적용합니다.
- 액션 버튼 크기를 줄이고, 메시지 아이콘 hover/focus 및 목록 행 선택 효과를 추가합니다.
- 지원자 관리 전체 영역에 배경색을 적용하고 현황 카드·제목 테두리를 정리합니다.
- 빈 상태를 `현재 지원자가 없습니다.`로 변경하고 중앙 배치를 적용합니다.
- 프로필 사진이 없으면 회색 원에 닉네임 첫 글자를 표시합니다.

## 5. 모집 인원 검증

- 모집 예정 인원을 변경할 때 동일 트랜잭션에서 현재 멤버 수를 확인합니다.
- 현재 4명/정원 5명에서 정원 3명으로 변경하면 409 `RECRUITMENT_TARGET_BELOW_MEMBER_COUNT`로 거절합니다.
- 화면에 `현재 참여 인원보다 모집인원은 적을 수 없습니다.` 팝업을 표시하고 확인 버튼을 우측 하단에 배치합니다.
- 정원을 현재 멤버 수와 같게 변경하면 모집을 마감합니다. 정원 확대·제한 해제는 허용합니다.
- 동시 승인에 따른 재시도 시 참여 인원을 다시 확인합니다.
- 프로젝트 상세 화면의 모집 상태에도 정원 충족 여부를 반영합니다.

## 6. 내 프로젝트·설정·멤버 목록

- 모집 및 지원 박스를 우측 협업 공간 위로 이동합니다.
- 내 프로젝트 화면의 프로젝트 대시보드 진입 버튼을 제거합니다. 헤더의 대시보드 메뉴는 유지합니다.
- 프로젝트 설정·모집 설정 중복 버튼을 제거하고 등록 버튼 왼쪽의 소유자 전용 톱니바퀴 아이콘으로 통합합니다.
- 지원자 관리 버튼을 모집 및 지원 박스 우측 상단에 배치합니다.
- 프로젝트 멤버 팝업을 사진·닉네임 / 오너·멤버 배지 / 말풍선 아이콘의 한 줄 목록으로 변경합니다.
- 오너 배지는 검정 배경·황금색 글씨, 멤버 배지는 파란색으로 표시합니다. 본인에게 메시지 보내기는 표시하지 않습니다.
- 프로젝트 설정의 상세설명 입력창을 확대하고 좌우 박스 하단이 맞도록 유연하게 높이를 조정합니다. 모바일에서는 세로 배치를 사용합니다.
- 기존 프로젝트 설정의 협업 링크는 기본 두 입력 칸을 표시하되 필수 입력으로 취급하지 않습니다.
- 빈 링크 칸은 저장에서 제외하고, 일부 입력된 링크는 이름·주소를 모두 검증합니다. 최대 4개 제한은 유지합니다.
- 링크 추가·제거 버튼에 클릭 커서와 상호작용 효과를 적용합니다.
- 변경사항 폐기 시 임시 저장을 제거하고, 해당 프로젝트가 선택된 내가 참여한 프로젝트 화면으로 복귀합니다.
- 프로젝트 등록 버튼을 검정색 `프로젝트 등록 +` 스타일로 통일합니다.
- 프로젝트 상세·내 프로젝트 설명 글씨를 검정색으로 조정하고, 링크 복사 피드백을 버튼 근처에 표시합니다.

## 7. 알림센터·상단 종 알림

- 종 알림 팝오버를 헤더 하단에 붙이고 프로젝트 탐색 텍스트·종 버튼 위치를 기준으로 폭과 좌우 정렬을 조정합니다.
- 팝오버에는 읽지 않은 알림만 표시하고, 읽기 성공 시 즉시 목록에서 제외합니다. 읽음은 삭제 API를 호출하지 않습니다.
- 알림센터의 전체 탭에서는 읽은 알림도 계속 확인할 수 있습니다.
- 알림센터 탭은 전체 / 읽지 않음만 제공하고 지원자 관리와 같은 탭 스타일을 적용합니다.
- 기본 행 배경과 좌우 선택 여백을 정리하고 마우스가 올라갔을 때만 hover 효과를 표시합니다.
- 알림센터에 휴지통 선택 모드, 읽은 알림 체크·현재 페이지 전체 선택·삭제·취소를 추가합니다. 팝오버에는 삭제 UI를 추가하지 않습니다.
- 읽은 알림만 삭제하는 기존 서버 정책을 유지하고, 삭제 일부 실패 시 남은 항목을 재시도할 수 있도록 합니다.
- 페이지·필터 전환 시 선택을 초기화하고 빈 상태·로딩·실패 표시를 정리합니다.
- 프로젝트 좋아요 알림의 상세 페이지 이동 경로를 허용합니다.

## 8. 좋아요 알림

- 프로젝트 좋아요 최초 생성 시 소유자 알림도 같은 트랜잭션에서 생성합니다.
- 중복 좋아요 요청은 추가 알림을 만들지 않으며 본인 프로젝트 좋아요는 본인 알림을 만들지 않습니다.
- 좋아요 취소 후 다시 좋아요하면 새 eventId의 알림을 생성합니다.
- 알림 저장 실패 시 좋아요 저장도 롤백합니다.

## 9. 헤더·로그인·탐색·공통 스타일

- 로그인 화면의 `또는` 문구를 제거하고 로그인·Google 로그인 버튼을 나란히 배치합니다. Google 아이콘을 추가합니다.
- 로그인·비로그인 헤더에 고정 배치와 메뉴 hover/active 효과를 적용하고 밑줄은 텍스트 바로 아래에 표시합니다.
- 헤더 아이콘·프로필의 상호작용 및 반응형 스타일을 정리합니다.
- 공통 SelectDropdown과 스타일·키보드 접근성 테스트를 추가하고 프로젝트 탐색 정렬 및 내 프로젝트 선택에 적용합니다. 기존 탐색 정렬 전용 CSS를 제거합니다.
- 탐색 필터 제목을 검색 필터로 바꾸고 글씨를 줄입니다. 구분선과 모집 상태 제목을 제거해 모집 상태·기술 스택 영역을 위로 올립니다.
- 초기화 버튼·체크박스 디자인·체크 목록 간격은 유지합니다.
- 회원탈퇴 진입·확인 버튼을 프로젝트 삭제와 같은 붉은 윤곽선 스타일로 변경합니다.
- 공통 스타일 변수·페이지 간격 등 관련 스타일을 함께 조정합니다.

## 검증 및 배포 확인

자동 검사 결과와 수동 검증 범위는 아래 최종 결과를 따릅니다. 실행된 검사 중 실패와 미실행 항목을 통과로 처리하지 않습니다.

- API 관련 검사: 67개 중 63개 통과, DB 연결 환경 미설정으로 4개 제외, 실패 0개.
- 웹 전체 검사: 256개 중 253개 통과, 3개 실패. `ApplyDialog.test.jsx` 2개와 `BookmarkPanel.test.jsx` 1개이며 이전 검사에서도 확인된 실패입니다. 이 파일들은 비교 기준 main과 차이가 없지만, main에서 같은 조건으로 재실행한 결과는 아닙니다.
- 전체 lint: `auth-session.js:80`의 기존 `react-hooks/set-state-in-effect` 오류가 남아 있습니다. 해당 파일은 기준 main과 차이가 없습니다.
- 프로덕션 웹 빌드 통과. 빌드 검사 프로세스에만 `API_INTERNAL_URL=http://api:4000`을 지정했습니다.
- Prisma 스키마 검사 및 git diff 공백 검사 통과. 이번 코드의 폐기 경로 테스트에서 발견한 Link 사용 lint 오류는 수정했습니다.

- 수동 확인: 두 계정 간 메시지·읽음 즉시 갱신.
- 수동 확인: Debezium 중지 중 Outbox 저장 후 재시작 시 동일 eventId가 Kafka에 도착하고 커넥터·task가 RUNNING으로 복귀.
- 수동 확인: 잘못된 Kafka 이벤트를 소비자 DLQ로 이동한 뒤 정상 메시지 처리 계속.
- 미검증: 실제 인프라의 DLQ 발행 자체 실패, Kafka 브로커 중단·재시작 및 다중 API 노드 시나리오. DLQ 발행 실패 시 offset 미커밋은 자동 테스트로 확인.
- 배포 전 마이그레이션과 Prisma 생성이 필요합니다. 로컬 Compose 설정을 운영용 보안 설정으로 간주하지 않습니다.
- 기본 실행과 Kafka 모드 실행이 다릅니다. 전체 전달 경로는 `npm run dev:chat` 또는 `CHAT_EVENT_TRANSPORT=kafka` 설정으로 활성화합니다.

## 변경 파일 전체 목록

`A`: 추가, `M`: 수정, `D`: 삭제. 본문 문서도 목록에 포함합니다.

```text
M	apps/api/package.json
M	apps/api/src/app.js
M	apps/api/src/modules/applications/review.js
A	apps/api/src/modules/applications/review.test.js
M	apps/api/src/modules/chat/repository.js
M	apps/api/src/modules/chat/repository.test.js
M	apps/api/src/modules/chat/router.js
M	apps/api/src/modules/chat/service.js
M	apps/api/src/modules/chat/service.test.js
M	apps/api/src/modules/chat/test-support/memory-repository.js
M	apps/api/src/modules/likes/service.js
A	apps/api/src/modules/likes/service.test.js
M	apps/api/src/modules/notifications/application-events.js
A	apps/api/src/modules/notifications/application-events.test.js
A	apps/api/src/projects/recruitment-target.test.js
M	apps/api/src/projects/service.js
M	apps/api/src/server.js
A	apps/web/public/google-g.svg
M	apps/web/src/app/account/account.module.css
M	apps/web/src/app/globals.css
M	apps/web/src/app/login/login-form.js
M	apps/web/src/app/login/login-form.test.jsx
M	apps/web/src/app/login/login.module.css
M	apps/web/src/app/project/ProjectList.module.css
M	apps/web/src/app/project/[id]/ProjectDetail.module.css
M	apps/web/src/app/project/[id]/_components/ProjectLinkCopy.js
M	apps/web/src/app/project/[id]/page.js
M	apps/web/src/app/project/[id]/page.test.jsx
M	apps/web/src/app/project/_components/ProjectListFilters.js
M	apps/web/src/app/project/_components/ProjectSortDropdown.js
D	apps/web/src/app/project/_components/ProjectSortDropdown.module.css
M	apps/web/src/components/app-header.test.jsx
M	apps/web/src/components/authenticated-header.js
M	apps/web/src/components/authenticated-header.module.css
M	apps/web/src/components/authenticated-header.test.jsx
A	apps/web/src/components/dropdown/Dropdown.module.css
A	apps/web/src/components/dropdown/SelectDropdown.jsx
A	apps/web/src/components/dropdown/SelectDropdown.test.jsx
M	apps/web/src/components/public-header.js
M	apps/web/src/components/public-header.module.css
A	apps/web/src/features/applications/ApplicantProfileDialog.jsx
A	apps/web/src/features/applications/ApplicantProfileDialog.module.css
M	apps/web/src/features/applications/ApplicantsPanel.jsx
A	apps/web/src/features/applications/ApplicantsPanel.test.jsx
M	apps/web/src/features/applications/api.js
A	apps/web/src/features/chat/ChatIcon.jsx
M	apps/web/src/features/chat/chat-widget.js
M	apps/web/src/features/chat/chat-widget.module.css
M	apps/web/src/features/chat/chat-widget.test.jsx
M	apps/web/src/features/chat/client.js
M	apps/web/src/features/chat/client.test.js
M	apps/web/src/features/notifications/Notifications.jsx
M	apps/web/src/features/notifications/Notifications.module.css
A	apps/web/src/features/notifications/Notifications.test.jsx
M	apps/web/src/features/project-management/CollaborationSpace.js
M	apps/web/src/features/project-management/MyProjects.js
M	apps/web/src/features/project-management/MyProjects.test.jsx
M	apps/web/src/features/project-management/ProjectEditor.js
M	apps/web/src/features/project-management/ProjectEditor.test.jsx
M	apps/web/src/features/project-management/ProjectMembersDialog.js
M	apps/web/src/features/project-management/ProjectWorkspace.module.css
M	apps/web/src/features/project-management/project-management.module.css
M	apps/web/src/styles/variables.css
M	package-lock.json
M	package.json
A	PR_DESCRIPTION.md
A	apps/api/prisma/migrations/20261215090000_chat_outbox/migration.sql
A	apps/api/prisma/models/outbox.prisma
A	apps/api/src/modules/chat/events.js
A	apps/api/src/modules/chat/events.test.js
A	apps/api/src/modules/chat/kafka.js
A	apps/api/src/modules/chat/outbox.js
A	docker-compose.chat.yml
A	infra/chat/README.md
A	infra/chat/connector.json
A	scripts/chat.mjs
A	scripts/register-chat-connector.mjs
```
