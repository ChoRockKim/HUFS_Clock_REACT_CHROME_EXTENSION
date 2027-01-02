# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # 로컬 개발 서버 실행 (Vite)
npm run build     # Chrome Extension 빌드 → dist/
npm run lint      # ESLint 검사
npm run deploy    # build + zip 생성 (Chrome Web Store 업로드용 deploy.zip)
```

## Architecture

### Chrome Extension 구조
Manifest V3 기반. `chrome_url_overrides.newtab`으로 새 탭을 `index.html`로 교체한다. 권한은 `storage`와 `https://hufs-clock-api.vercel.app/*`만 사용.

빌드 결과물(`dist/`)을 크롬 확장 프로그램 관리자에 로드하거나, `npm run deploy`로 zip을 만들어 Web Store에 업로드한다.

### 페이지 흐름
```
App.jsx
 ├─ selectedCampus 없음 → IntroSelect (캠퍼스 첫 선택 화면)
 └─ selectedCampus 있음 → Swiper (세로 슬라이드)
      ├─ Slide 1: MainPage  (공지, 시각, 카운트다운, 학식, 북마크)
      └─ Slide 2: SubPage1  (도서관 여석, 날씨, 랜덤메뉴, 시간표)
```

### 전역 상태 — `src/store/useSettingStore.js`
Zustand + persist 미들웨어. 크롬 환경에서는 `chrome.storage.local`, 로컬 개발 환경에서는 `localStorage`를 자동 전환하는 `smartStorageAdapter`를 통해 저장.

저장 키:
| 키 | 타입 | 설명 |
|---|---|---|
| `selectedCampus` | `'SEOUL'` \| `'GLOBAL'` | 캠퍼스 선택 |
| `userName` | string | 사용자 이름 |
| `enterYear` | string | 입학년도 |
| `bgIndex` | number | 레거시 배경 사진 순번 (2.2.5 이전 저장본 폴백용, 더는 쓰지 않음) |
| `bgByCampus` | object | 캠퍼스별 배경 선택값 (기본 사진 순번 또는 `'my:<id>'`, 예: `{ SEOUL: 2, GLOBAL: 'my:...' }`) |
| `inCartCourse` | array | 시간표 장바구니 |
| `userLink` | array | 북마크 링크 (고정 4개 + 커스텀 최대 8개, id 0~11) |
| `customBookmarkCount` | number | 표시할 커스텀 북마크 수 (기본 4, 최소 4, 최대 8, 2개 단위) |
| `lastSeenNoticeId` | number \| null | 마지막으로 읽은 앱 공지 id ("개발자 공지" 버튼 클릭 시 갱신, 안 읽음 배지 판단에 사용) |
| `isBookmarkPinned` | boolean | 바로가기 패널 고정 여부 |

캠퍼스 값은 반드시 문자열 `'SEOUL'` 또는 `'GLOBAL'`이어야 한다. 레거시 객체가 들어오면 `App.jsx`가 감지해 `resetCampus()`로 초기화. `persist`의 `version`을 올릴 때는 기존 사용자 설정이 지워지지 않도록 `migrate`도 함께 고친다. `persist`의 `merge` 옵션이 복원·동기화 시 손상된 저장본과 필드(`userLink`, `inCartCourse`, `customBookmarkCount`, `bgByCampus`)를 한 번에 보정하며, 정상 데이터와 모르는 필드는 그대로 보존하고 보정 시 필드 이름만 `console.warn`으로 남긴다.

### 캠퍼스 설정 — `src/constants/campusConfig.js`
`CAMPUS_DATA['SEOUL']`, `CAMPUS_DATA['GLOBAL']` 객체에 API 경로와 배경 이미지 배열(`background`)이 묶여 있다. "배경변경" 버튼으로 `BackgroundModal`을 열어 사진을 고르면 기본 사진은 `setBgIndex(index)`로, 내 사진은 `setBgPhoto(id)`로 `bgByCampus[캠퍼스]`에 저장한다. `App.jsx`는 내 사진이면 IndexedDB(`hufs-clock-bg-photos`, 최대 5장, 두 캠퍼스 공용)에서 `display` 하나만 읽어 배경으로 쓰고, 기본 사진이거나 내 사진을 찾지 못하면 `getCampusBgIndex()` 결과로 인라인 `backgroundImage`를 적용한다. 내 사진 추가는 모달 안에서 안내(`PhotoGuide`) → 자르기(`PhotoCropper`) 흐름으로 진행하며, 저장된 사진도 `source`로 위치를 다시 맞출 수 있다. 사진을 추가하려면 배열에 넣기만 하면 된다. 새 캠퍼스를 추가하거나 API 경로를 바꿀 때 이 파일을 수정한다.

### 데이터 페칭 — `src/api/` + `src/hooks/useSchoolData.jsx`
TanStack React Query 5 + `PersistQueryClientProvider`로 캐시를 IndexedDB(`localStorage` 래퍼)에 영속화.

| 훅 | 파일 | 캐시 | 설명 |
|---|---|---|---|
| `useData()` | `api/request.js` | 30분 | 학교 종합 데이터 (공지·학식·학사일정) |
| `useBundleData()` | `hooks/useSchoolData.jsx` | 5분 | 위와 동일, bundle 엔드포인트 |
| `useLibraryData()` | `api/library.js` / `hooks/useSchoolData.jsx` | 1분 | 도서관 열람실 여석 |
| `useWeatherData()` | `api/weather.js` | 10분 | 날씨 (캠퍼스별) |
| `useAppNotices()` | `api/appNotices.js` | 0 (항상 최신) | 운영자 공지 |
| `useTimeTableDepts()` | `api/timeTableDepts.js` | 1시간 | 학기·캠퍼스별 학과·영역 목록 (실패·미공개 시 내장 목록 폴백) |
| `fetchTimeTable()` | `api/timeTable.js` | — | 시간표 검색 (POST, React Query 미사용) |

외부 API 서버는 `https://hufs-clock-api.vercel.app` 단일 오리진.

API 문서(OpenAPI 3.1) 최신본 주소는 `https://raw.githubusercontent.com/ChoRockKim/Hufs_Clock_API/main/openapi.yaml`이며, API를 다루는 작업 전에 이 주소에서 최신본을 읽는다. 옛 버전이 되므로 이 레포에 복사해 두지 않는다. 손으로 쓰는 문서라 실제 응답과 다르면 실제 응답이 맞다.

오프라인/에러 처리 패턴: `isLoading && !data` / `isError && !data`로 캐시가 있으면 캐시를 그대로 표시하고, 캐시가 없을 때만 로딩·에러 UI를 노출한다. `src/queryClient.js`의 `shouldDehydrateQuery`는 기본 규칙(`success`만 저장)을 유지하되, `schoolData` 쿼리는 `error` 상태여도 데이터가 있고 `dataUpdatedAt`이 `maxAge`(3일) 이내면 영속 캐시에 보존한다(복원 시에도 3일 초과 `schoolData`는 제외). `onlineManager`는 `navigator.onLine`을 보지 않고 `true`로 시작하므로, `queryClient.js`의 `setupOnlineRefetch`가 `window`의 `online` 이벤트마다 화면에서 쓰는 쿼리 중 낡았거나 실패한 것을 다시 요청한다(`cancelRefetch: false`). `navigator.onLine`이 잘못 `false`인 컴퓨터가 있어 `onlineManager.setOnline(navigator.onLine)`은 쓰지 않는다. `MealTable.jsx`는 `src/utils/mealWeek.js`로 `dataUpdatedAt`이 한국 시간 일요일 0시 기준 이번 주인지 검사해 지난주 학식을 숨기고 안내 문구를 표시한다. 서울 캠퍼스 응답에 `faculty_meals` 필드가 있으면 `MealTable.jsx`가 학식 목록 아래에 `교수회관` 접두사로 오늘 석식을 함께 표시하며, 필드가 없거나 배열이 아니거나 빈 배열·오늘 메뉴 비어 있음·지난주 데이터·일요일이면 줄을 그리지 않는다.

### 앱 공지 시스템
- 백엔드: `Hufs_Clock_API/app_notices.json`에 공지 배열 직접 편집 → `GET /api/app-notices`로 제공
- 프론트: `src/hooks/useAppNotice.js` — `hasHydrated`가 true이고 `latest.id > (lastSeenNoticeId ?? 0)`이면 `hasUnread`가 `true`가 되어 `MainPage.jsx`의 "개발자 공지" 버튼 우상단에 빨간 배지를 표시한다. 새 탭을 열 때 자동 팝업이나 자동 읽음 처리는 하지 않는다.
- "개발자 공지" 버튼을 누르면 SweetAlert2 글래스모피즘 토스트로 최신 공지를 표시하고, 복원 완료 상태이면서 안 읽은 공지일 때만 `lastSeenNoticeId`를 최신 id로 저장한다. 공지가 없거나 불러오지 못한 경우 안내 토스트만 띄우고 읽음 처리하지 않는다.
- 공지 토스트(`.app-notice-toast`, 닫힘 애니메이션 중 제외)가 떠 있을 때 "개발자 공지" 버튼을 다시 누르면 `Swal.close()`로 닫히며, `dev_notice_open` 통계와 읽음 처리는 열 때만 수행한다.

### 사용 통계 (GA4) — `src/api/track.js`
- `track(name, params)` → `POST https://hufs-clock-api.vercel.app/api/track` → 서버가 GA4 Measurement Protocol로 전달. `api_secret`은 Vercel 환경변수(`GA_MEASUREMENT_ID`, `GA_API_SECRET`)에만 있다.
- 익명 `client_id`(UUID)는 `chrome.storage.local`의 `hufs-clock-cid`, 세션(30분 타임아웃)은 `hufs-clock-session`.
- 개발 모드(`import.meta.env.DEV`)에서는 전송하지 않고 `console.debug`만 찍는다.
- 새 이벤트를 추가하면 API 서버 `index.py`의 `TRACK_EVENT_NAMES` 화이트리스트에도 넣어야 한다 (없으면 서버가 버림).
- 이름·입학년도·사용자가 만든 북마크 이름/URL 같은 개인 정보는 params에 넣지 않는다.

### 바로가기(북마크) — `src/components/LinkButtons/LinkButtons.jsx`
- 고정 4개(id 0~3) + 커스텀 슬롯(id 4~11). `customBookmarkCount`(4~8)만큼 커스텀 슬롯을 가상으로 생성하고 `storedCustom[i] ?? 빈슬롯` 패턴으로 렌더링.
- 우상단 핀 버튼으로 패널 고정 가능. 고정 시 `z-index: 1`로 낮아져 다른 UI 뒤로 들어감.
- 커스텀 북마크 추가 시 URL에 `https://`가 없으면 자동 prefix. `new URL()` 검사 실패 시 토스트 에러.
- 삭제 시 `removeUserLink`가 해당 슬롯을 `'북마크 추가'` 빈 상태로 리셋 (데이터 손실 없음).

### SweetAlert2 토스트 스타일
`src/App.scss`에 `.glass-toast`, `.glass-toast-title`, `.glass-toast-show`, `.glass-toast-hide` 클래스 정의. 모든 toast는 이 클래스를 공통으로 사용한다.

### 시간표 기능
- `TimeSearch.jsx` — 검색 조건 입력, `useTimeTableDepts()`로 서버 학과·영역 목록을 받아오고 불가 시 `deptCode.js` 비상용 내장 목록으로 폴백
- `src/api/timeTableDepts.js` — 학기·캠퍼스별 학과·영역 목록 React Query 훅 및 영역별 폴백 판정 함수
- `deptCode.js` — 서버 장애·오프라인·미공개 학기 대비 비상용 내장 학과·영역 목록
- `TimeTable.jsx` — `inCartCourse`(Zustand)를 그리드로 렌더링
- `src/utils/timeParser.js` — API 응답의 시간 문자열을 교시 번호로 파싱
- `src/utils/term.js` — 현재 날짜 기준 기본 연도·학기 및 3개 연도 목록(내년·올해·작년) 계산

### 종강 카운트다운 로직 — `src/components/LeftTime/LeftTime.jsx`
API 응답 `data.schedule`의 `first_start`, `first_end`, `second_start`, `second_end`(MM.DD 형식)를 읽어 현재 구간을 판별한다:
1학기 중 → 1학기 종강, 여름방학 → 2학기 개강, 2학기 중 → 2학기 종강, 방학 종료 → 새 학기 개강 (연도 자동 +1).
종강 당일은 축하 메시지로 early return.

`src/utils/scheduleCache.js`가 유효한 `first_start`·`first_end`(`MM.DD`)가 포함된 서버 응답을 받을 때마다 학사일정만 별도로 `localStorage`(`hufs-clock-schedule-cache`, 두 캠퍼스 공용)에 저장한다. `LeftTime.jsx`는 서버 일정이 유효하면 이를 쓰고, 로딩 중·오프라인·빈 `schedule: {}` 응답일 때는 한국 시간 기준 같은 학년도(3월 1일 ~ 다음 해 2월 말일)에 저장된 저장본으로 폴백한다.

### 스타일
컴포넌트마다 동명의 `.scss` 파일이 쌍으로 존재. 전역 스타일과 `hufs-font-m` `@font-face` 선언은 `src/index.scss`에 한 번만 두고, App 레벨 배경·레이아웃은 `src/App.scss`에 둔다.
글자 크기는 `_tokens.scss`의 8단계(`$font-size-10`~`$font-size-24`, 본문 `17px` 유지)를 사용하며, 대형 카운트다운·타이틀·기온 숫자·아이콘 7종(`30/35/40/50/55/60/70px`)은 예외로 유지한다.
공통 스타일은 `src/styles/` 아래 Sass partial로 분리해 각 `.scss` 파일에서 `@use`로 가져다 쓴다:
- `src/styles/_tokens.scss` — 폰트명, 글래스 카드 배경색·표면 값, 기본 글자 그림자(`$text-shadow-basic`), 공지사항 카드 세로 위치(`$notice-card-top`, `$notice-card-bottom`) Sass 변수
  - 역할별 공통 색 토큰(`$surface-panel`, `$surface-control`, `$surface-control-strong`, `$surface-control-hover`, `$surface-dropdown`, `$surface-hover-subtle`, `$surface-hover-medium`, `$color-text-secondary`, `$color-brand-navy` 등)으로 비슷한 반투명 색을 통일한다(`$widget-bg`·공지 카드 0.15·시간표 강의 10색은 유지).
- `src/styles/_glass.scss` — `%glass-card`(및 `::before`, `::after`) placeholder. 배경색은 `@use '.../styles/glass' with ($bg: ...)`로 지정하고(기본값 `tokens.$glass-bg-white-05`), `::after` 그라데이션 제외가 필요하면 `$show-after-background: false`를 전달한다. 기존 선언 순서를 유지하기 위해 `@extend %glass-card`로 사용.
- `src/styles/_text-shadow.scss` — `%text-shadow-basic` placeholder (`@extend %text-shadow-basic` 또는 `tokens.$text-shadow-basic` 직접 참조).
- `src/styles/_breakpoints.scss` — 화면 크기 분기점 숫자와 `@media` 믹스인, 최소 배치 너비(`$min-layout-width: 900px`)를 한곳에서 관리한다. 다른 `.scss` 파일에 `@media` 숫자를 직접 쓰지 않고, 해당 컴포넌트 `.scss` 선택자 바로 옆에 `@include bp.<이름> { }`으로 둔다. 창 너비가 600~899px이면 900px 최소 배치를 유지하고 가로 스크롤하며, 599px 이하에서는 CSS만으로 다른 UI와 SweetAlert2를 숨기고 `PC로 접속해주세요!` 문구만 표시한다.

모서리 반경은 `_tokens.scss`의 4단계(`$radius-sm` 5px, `$radius-md` 10px, `$radius-lg` 16px, `$radius-xl` 20px)와 원형(`$radius-full` 50%)을 사용한다.

공지사항 카드와 로딩 스켈레톤은 `$notice-card-top`(`max(110px, min(calc(100vh - 580px), 40vh))`)과 `$notice-card-bottom`(`180px`)을 공유해, 화면 높이 약 967px 이하에서는 기존 높이(400px, 작은 화면은 `top: 110px`)를 유지하고 그보다 크면 화면 비율에 맞춰 높이가 늘어난다.
두 번째 화면 위젯 5개(`LibrarySeats`, `Weather`, `RandomMenu`, `TimeTable`, `TimeSearch`)의 배경은 `$widget-bg`(`$glass-bg-black-15`)로 통일해 한 곳에서 일괄 변경한다.
겹침 순서는 `_tokens.scss`의 9층 z-index 토큰(`$z-background` -1 ~ `$z-overlay` 20)으로 관리해 기존 상하 관계를 유지한다.
