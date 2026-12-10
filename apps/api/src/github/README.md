# GitHub 대표 프로젝트

[이슈 #137](https://github.com/commit-us/p-join-app/issues/137)

## 사용자 흐름

계정 설정에서 GitHub를 연결한 뒤 본인 소유 공개 저장소를 최대 3개 선택하고 순서를 지정한다. fork도 선택할 수 있다. 저장을 누르면 공개 프로필과 프로젝트 멤버 대화상자에 저장소 이름, GitHub 링크, 설명, 주요 언어가 표시된다. 설명과 언어가 비어 있으면 해당 줄을 생략한다. 연결 해제와 선택 제거는 한 트랜잭션에서 처리한다.

## API

| HTTP | 경로 | 응답 또는 입력 |
| --- | --- | --- |
| GET | `/api/users/me/github` | `{ data: { connected, connectionId, login, selections } }` |
| POST | `/api/users/me/github/connect` | `{ data: { authorizationUrl } }` |
| GET | `/api/users/me/github/callback` | OAuth 응답 검증 후 `/account?github=…`로 303 이동 |
| DELETE | `/api/users/me/github` | 연결 및 선택 삭제 후 204 |
| GET | `/api/users/me/github/repositories?page=1` | `{ data: { repositories, nextPage } }` |
| PUT | `/api/users/me/github/featured-repositories` | `{ repositoryIds: ["123", "456"] }`를 순서대로 저장하고 설정 상태 반환 |

계정 API는 세션이 필요하며 POST, PUT, DELETE에 기존 Origin 및 CSRF 검사를 적용한다. 콜백의 state는 시작한 세션에 묶인 일회용 값이다. OAuth 계정 ID는 문자열로 저장하고 사용자 토큰은 계정 확인 직후 폐기한다. 연결을 시작하는 Origin은 등록된 콜백 Origin과 일치해야 한다.

콜백 결과는 `connected`(연결), `cancelled`(승인 취소), `conflict`(계정 연결 충돌), `failed`(기타 실패)다. 실패 로그는 처리 단계와 허용된 GitHub 오류 코드만 포함한다. 선택 저장 중 더 최신 변경이 반영되면 409 `GITHUB_SELECTION_CONFLICT`를 반환한다. 재로그인 후에는 해당 사용자와 현재 GitHub 연결에 해당하는 초안을 복원하고 사용자가 직접 다시 저장한다.

본인 및 공개 프로필 응답의 `featuredRepositories`와 프로젝트 상세의 `owner.featuredRepositories`는 순서대로 `{ name, url, description, language }`를 제공한다. `githubUrl`은 연결된 계정의 공개 GitHub 프로필 주소이며 미연결 시 `null`이다. 공개 응답에는 OAuth 계정 상태와 저장소 ID가 포함되지 않는다.

## 데이터와 동기화

- `user_external_accounts`에 GitHub 계정 ID와 연결 시점의 로그인명을 저장한다. 고유 제약이 p-join 사용자와 GitHub 계정 양쪽의 중복 연결을 막는다. `selection_version`을 저장 시 비교하고 증가시켜 늦게 도착한 요청이 더 최신 선택을 덮어쓰지 않게 한다.
- `github_authorizations`는 세션당 진행 중인 OAuth 요청 하나를 기록한다. state는 10분 동안 유효하며 세션 삭제 시 함께 제거된다.
- `github_repositories`는 연결별 저장소 ID와 위치, 카드 데이터, 공개 확인 및 다음 확인 시각을 기록한다. 위치는 0~2 범위에서 유일하다.
- API 서버는 1분마다 확인 기한이 지난 저장소를 조회한다. 성공 시 다음 확인은 6시간 뒤이며, 일시적 실패는 1시간 뒤 다시 시도한다. 서버가 여러 대면 DB의 조건부 갱신으로 같은 확인을 중복 처리하지 않도록 한다.
- 삭제·비공개·소유권 변경이 확인된 카드는 숨기고 설정에 사용 불가 상태를 표시한다. 다시 노출하려면 선택을 저장해야 한다. 일시적 실패라면 마지막 공개 확인 후 24시간까지 카드를 유지하며, 다시 확인되면 복구한다. 프로필 조회 자체는 GitHub API에 의존하지 않는다.

## 운영 설정

1. Prisma 마이그레이션을 적용한다.
2. GitHub OAuth App에 웹 주소의 `/api/users/me/github/callback`을 등록한다. 운영 웹 주소는 `FRONTEND_ORIGINS`에 포함하고 HTTPS를 사용한다.
3. API 서버에 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`를 설정한다. 공개 API 호출량이 필요한 경우 서버 전용 `GITHUB_PUBLIC_API_TOKEN`을 설정한다. 로컬 예시는 [.env.example](../../../../.env.example)에 있다.
