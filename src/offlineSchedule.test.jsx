import { useState } from 'react'
import process from 'node:process'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { SCHEDULE_CACHE_KEY, saveScheduleCache, loadScheduleCache } from './utils/scheduleCache'
import { isSameKstWeek } from './utils/mealWeek'

const mockAxiosGet = vi.fn()

vi.mock('axios', () => ({
  default: {
    get: (...args) => mockAxiosGet(...args),
  },
}))

vi.mock('./api/track', () => ({
  default: vi.fn(),
}))

vi.mock('./hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

const HOUR = 1000 * 60 * 60
const DAY = 24 * HOUR

function createSampleSchoolData({
  noticeTitle = '4월 학사 공지사항',
  schedule = {
    first_start: '03.02',
    first_end: '06.21',
    second_start: '09.01',
    second_end: '12.20',
  },
  mondayMenu = '이번주 월요일 제육덮밥',
  wednesdayMenu = '이번주 수요일 돈까스',
} = {}) {
  const menus = [
    { name: mondayMenu, price: '5500원' },
    { name: '화요일 비빔밥', price: '5000원' },
    { name: wednesdayMenu, price: '6000원' },
    { name: '목요일 김치찌개', price: '5000원' },
    { name: '금요일 카레라이스', price: '5000원' },
    { name: '토요일 우동', price: '4500원' },
  ]

  return {
    notices: [
      {
        date: '2026.04.15',
        title: noticeTitle,
        link: 'https://www.hufs.ac.kr/notice/1',
      },
    ],
    meals: [{ time: '중식', menus }],
    schedule,
    timestamp: '2026-04-15T00:00:00',
  }
}

// 매 새 탭 시뮬레이션마다 실제 queryClient.js(persistOptions/persister)와 컴포넌트를 같은 모듈 그래프에서 새로 로드한다.
// persister 내부의 asyncThrottle 타임스탬프가 테스트 간에 간섭하지 않도록 보장한다.
async function openNewTab({
  campus = 'SEOUL',
  showNotice = true,
  showMeal = false,
  showLibrary = false,
  mealOn = true,
  online = true,
  useAppClient = false,
} = {}) {
  vi.resetModules()
  // 앱 모듈을 불러오기 전에 값을 맞춘다. 앱 코드가 onlineManager를 건드리면 그대로 드러난다.
  const { QueryClient, onlineManager } = await import('@tanstack/react-query')
  onlineManager.setOnline(online)

  const [
    { PersistQueryClientProvider },
    { default: useSettingStore },
    { queryClient: baseQueryClient, persistOptions },
    { default: LeftTime },
    { default: NoticeTable },
    { default: MealTable },
    { default: LibrarySeats },
  ] = await Promise.all([
    import('@tanstack/react-query-persist-client'),
    import('./store/useSettingStore'),
    import('./queryClient.js'),
    import('./components/LeftTime/LeftTime'),
    import('./components/NoticeTables/NoticeTable'),
    import('./components/MealTable/MealTable'),
    import('./components/Library/LibrarySeats'),
  ])

  useSettingStore.setState({ selectedCampus: campus })

  // useAppClient: 실제 앱이 쓰는 queryClient(online 이벤트 리스너 등록 포함)를 그대로 사용한다.
  const client = useAppClient
    ? baseQueryClient
    : new QueryClient({
        defaultOptions: baseQueryClient.getDefaultOptions(),
      })

  const rendered = render(
    <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
      <LeftTime />
      {showNotice && <NoticeTable />}
      {showMeal && <MealTable mealOn={mealOn} />}
      {showLibrary && <LibrarySeats />}
    </PersistQueryClientProvider>,
  )

  return {
    ...rendered,
    client,
    persistOptions,
    onlineManager,
  }
}

// React 19에서는 act()가 끝날 때 렌더·이펙트가 커밋되므로 단계별로 act를 나눠 진행한다.
// 1단계: PersistQueryClientProvider 복원 완료(setIsRestoring(false)) 커밋 → useQuery 페칭 시작
// 2단계: fetch/재시도(최대 7초) + notifyManager(setTimeout 0) 완료 → 화면 커밋 및 persist 트리거
// 3단계: asyncThrottle(1초) 완료 → 최종 상태가 localStorage에 기록됨
async function settleSession() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000)
  })
}

describe('O1. 온라인으로 한 번 쓴 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('오프라인으로 연속 두 번 이상 새로 열어도 매번 종강 시계와 캐시된 학교 데이터가 유지된다', async () => {
    // Given: 실제 QueryClient, persistOptions, localStorage로 온라인 1회 저장 후 오프라인 복원→갱신 실패→저장→복원을 반복한다
    vi.setSystemTime(new Date('2026-04-15T03:00:00Z')) // 2026-04-15 12:00 KST
    mockAxiosGet.mockResolvedValueOnce({ data: createSampleSchoolData({ noticeTitle: '중간고사 일정 안내' }) })

    const tab1 = await openNewTab()
    await settleSession()

    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
    expect(screen.getByText('중간고사 일정 안내')).toBeInTheDocument()
    tab1.unmount()

    // When: 2시간 뒤 오프라인으로 첫 번째 새 탭을 열어 갱신이 실패하고 저장된다
    vi.setSystemTime(new Date(Date.now() + 2 * HOUR))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tab2 = await openNewTab()
    await settleSession()

    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
    expect(screen.getByText('중간고사 일정 안내')).toBeInTheDocument()
    expect(tab2.client.getQueryState(['schoolData', 'SEOUL'])?.status).toBe('error')
    tab2.unmount()

    // When: 2시간 뒤 오프라인으로 두 번째 새 탭을 다시 연다
    vi.setSystemTime(new Date(Date.now() + 2 * HOUR))

    const tab3 = await openNewTab()
    await settleSession()

    // Then: 두 번째 오프라인 실행에서도 종강 시계와 캐시된 공지사항이 그대로 보인다
    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
    expect(screen.queryByText('네트워크 연결을 확인해주세요.')).not.toBeInTheDocument()
    expect(screen.getByText('중간고사 일정 안내')).toBeInTheDocument()
    expect(tab3.client.getQueryData(['schoolData', 'SEOUL'])).toBeDefined()
    tab3.unmount()
  })
})

describe('O2. 마지막 접속에서 3일이 지난 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('3일 사이 오프라인으로 여러 번 열었더라도 3일이 지나면 종강 시계는 보이고 옛 공지는 남지 않는다', async () => {
    // Given: Day 0 온라인 접속 후 Day 1, Day 2에 오프라인으로 여러 번 열어 캐시 재저장을 거친다
    const day0 = new Date('2026-04-15T03:00:00Z').getTime()
    vi.setSystemTime(day0)
    mockAxiosGet.mockResolvedValueOnce({ data: createSampleSchoolData({ noticeTitle: '3일 전 옛 공지' }) })

    const tab0 = await openNewTab()
    await settleSession()
    expect(screen.getByText('3일 전 옛 공지')).toBeInTheDocument()
    tab0.unmount()

    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    // Day 1 오프라인 열기 (24시간 경과)
    vi.setSystemTime(day0 + 1 * DAY)
    const tab1 = await openNewTab()
    await settleSession()
    expect(screen.getByText('3일 전 옛 공지')).toBeInTheDocument()
    tab1.unmount()

    // Day 2 오프라인 열기 (48시간 경과)
    vi.setSystemTime(day0 + 2 * DAY)
    const tab2 = await openNewTab()
    await settleSession()
    expect(screen.getByText('3일 전 옛 공지')).toBeInTheDocument()
    tab2.unmount()

    // When: 마지막 온라인 접속에서 3일 1시간이 지난 뒤 오프라인으로 연다
    vi.setSystemTime(day0 + 3 * DAY + 1 * HOUR)
    const tab3 = await openNewTab()
    await settleSession()

    // Then: 별도 저장본으로 종강 시계는 계속 보이고, 옛 공지는 남지 않는다
    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
    expect(screen.queryByText('3일 전 옛 공지')).not.toBeInTheDocument()
    expect(screen.getByText('공지사항을 불러오지 못했습니다.')).toBeInTheDocument()
    tab3.unmount()
  })
})

describe('O3. 학교 사이트 크롤링이 실패한 날', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('서버가 200에 빈 schedule({})을 주면 저장본으로 종강 시계가 보이고 저장본이 지워지지 않는다', async () => {
    // Given: 먼저 정상 학사일정을 받아 저장본을 만들어 둔다
    const day0 = new Date('2026-04-15T03:00:00Z').getTime()
    vi.setSystemTime(day0)
    mockAxiosGet.mockResolvedValueOnce({ data: createSampleSchoolData() })

    const tab1 = await openNewTab()
    await settleSession()
    const savedBefore = window.localStorage.getItem(SCHEDULE_CACHE_KEY)
    expect(savedBefore).not.toBeNull()
    tab1.unmount()

    // When: 1시간 뒤 크롤링 실패로 서버가 200에 schedule: {}를 반환한다
    vi.setSystemTime(day0 + 1 * HOUR)
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({
        noticeTitle: '크롤링 실패일 공지',
        schedule: {},
      }),
    })

    const tab2 = await openNewTab()
    await settleSession()

    // Then: 저장본으로 종강 시계가 그대로 보이고 오류 문구도 뜨지 않으며 저장본도 지워지지 않는다
    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
    expect(screen.getByText(/\(6\.21\)/)).toBeInTheDocument()
    expect(screen.queryByText(/오류가 발생했습니다/)).not.toBeInTheDocument()
    expect(window.localStorage.getItem(SCHEDULE_CACHE_KEY)).toBe(savedBefore)
    tab2.unmount()
  })
})

describe('O4. 지난주에 학식을 받은 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('새 주에 오프라인으로 학식을 열면 지난주 메뉴 대신 안내 문구가 보인다', async () => {
    // Given: 토요일(2026-04-11 12:00 KST)에 온라인으로 학식을 받아 저장한다
    vi.setSystemTime(new Date('2026-04-11T03:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({ mondayMenu: '지난주 월요일 메뉴' }),
    })

    const tab1 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()
    tab1.unmount()

    // When: 다음 주 월요일(2026-04-13 18:00 KST, 3일 이내이지만 새 주)에 오프라인으로 학식을 연다
    vi.setSystemTime(new Date('2026-04-13T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tab2 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()

    // Then: 학식 창 제목은 그대로 있고 지난주 메뉴 대신 안내 문구가 보인다
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.queryByText('지난주 월요일 메뉴')).not.toBeInTheDocument()
    tab2.unmount()
  })
})

describe('O5. 일요일에 학식을 받은 학생', () => {
  const originalTz = process.env.TZ

  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
    if (originalTz === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = originalTz
    }
  })

  it('일요일에 받은 학식을 월요일에 오프라인으로 열면 이번 주 메뉴가 보인다', async () => {
    // Given: 일요일(2026-04-12 00:00 KST)에 온라인으로 새 주 학식을 받아 저장한다
    vi.setSystemTime(new Date('2026-04-11T15:00:00Z')) // 2026-04-12 00:00:00 KST
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({ mondayMenu: '일요일에 받은 월요일 제육' }),
    })

    const tab1 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()
    tab1.unmount()

    // When: 다음 날 월요일(2026-04-13 18:00 KST)에 오프라인으로 학식을 연다
    vi.setSystemTime(new Date('2026-04-13T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tab2 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()

    // Then: 이번 주 데이터로 인정되어 월요일 메뉴가 보인다
    expect(screen.getByText('일요일에 받은 월요일 제육')).toBeInTheDocument()
    expect(screen.queryByText('이번 주 학식 정보를 불러오지 못했습니다.')).not.toBeInTheDocument()
    tab2.unmount()
  })

  it('한국 시간 토요일 23:59와 일요일 0:00 경계 및 해외 시간대에서도 한국 시간 기준으로 주를 판정한다', async () => {
    // Given: 한국 시간 토요일 23:59:59, 일요일 00:00:00, 월요일 18:00 타임스탬프를 준비한다
    const sat2359Kst = new Date('2026-04-11T14:59:59Z').getTime() // 2026-04-11 23:59:59 KST
    const sun0000Kst = new Date('2026-04-11T15:00:00Z').getTime() // 2026-04-12 00:00:00 KST
    const mon1800Kst = new Date('2026-04-13T09:00:00Z').getTime() // 2026-04-13 18:00:00 KST

    // When: 실행 컴퓨터의 시간대를 미국 동부(America/New_York)와 UTC로 바꾼다
    for (const tz of ['America/New_York', 'UTC']) {
      process.env.TZ = tz
      expect(new Date(sun0000Kst).getTimezoneOffset()).not.toBe(-540)

      // Then: 해외 시간대에서도 토 23:59 KST와 일 00:00 KST는 다른 주, 일 00:00 KST와 월 18:00 KST는 같은 주다
      expect(isSameKstWeek(sat2359Kst, sun0000Kst)).toBe(false)
      expect(isSameKstWeek(sun0000Kst, mon1800Kst)).toBe(true)
    }

    // When: America/New_York 시간대에서 일요일 00:00 KST(뉴욕 토요일 오전 11시)에 받은 학식을 월요일 18:00 KST에 연다
    process.env.TZ = 'America/New_York'
    vi.setSystemTime(sun0000Kst)
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({ mondayMenu: '뉴욕 시간대 월요일 메뉴' }),
    })
    const tab1 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()
    tab1.unmount()

    vi.setSystemTime(mon1800Kst)
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))
    const tab2 = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()

    // Then: 뉴욕 시간대에서도 이번 주 메뉴로 정상 표시된다
    expect(screen.getByText('뉴욕 시간대 월요일 메뉴')).toBeInTheDocument()
    tab2.unmount()
  })
})

describe('O6. 해가 바뀐 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('12월에 받은 저장본으로 1월에 오프라인으로 열면 올해 3월 개강 시계가 보이고, 3월 1일 이후에는 쓰지 않는다', async () => {
    // Given: 2025년 12월 10일(2025학년도)에 받은 학사일정 저장본을 준비한다
    const dec2025 = new Date('2025-12-10T03:00:00Z').getTime()
    saveScheduleCache(
      {
        first_start: '03.02',
        first_end: '06.21',
        second_start: '09.01',
        second_end: '12.20',
      },
      dec2025,
    )
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    // When: 해가 바뀐 2026년 1월 15일(여전히 2025학년도)에 오프라인으로 연다
    vi.setSystemTime(new Date('2026-01-15T03:00:00Z')) // 2026-01-15 12:00 KST
    const tabJan = await openNewTab({ showNotice: false })
    await settleSession()

    // Then: 올해 3월 개강(3.2)까지의 카운트다운이 보인다
    expect(screen.getByText(/새 학기 개강까지\.\.\. \(3\.2\)/)).toBeInTheDocument()
    tabJan.unmount()

    // 경계 확인: 2026년 2월 28일 23:59:59 KST까지는 여전히 2025학년도라 유효하다
    expect(loadScheduleCache(new Date('2026-02-28T14:59:59Z').getTime())).not.toBeNull()

    // When: 같은 저장본으로 2026년 3월 1일 00:00:00 KST(새 학년도)에 오프라인으로 연다
    vi.setSystemTime(new Date('2026-02-28T15:00:00Z')) // 2026-03-01 00:00:00 KST
    const tabMar = await openNewTab({ showNotice: false })
    await settleSession()

    // Then: 이전 학년도 저장본을 쓰지 않고 네트워크 안내 문구가 보인다
    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
    expect(screen.queryByText(/개강까지|종강까지/)).not.toBeInTheDocument()
    tabMar.unmount()
  })
})

describe('O7. 다시 온라인이 된 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('새 일정을 받으면 화면과 저장본이 모두 새 일정으로 바뀐다', async () => {
    // Given: 기존 학사일정(6.21 종강)이 localStorage에 저장되어 있다
    const now = new Date('2026-04-15T03:00:00Z').getTime()
    vi.setSystemTime(now)
    saveScheduleCache(
      {
        first_start: '03.02',
        first_end: '06.21',
        second_start: '09.01',
        second_end: '12.20',
      },
      now - 1 * DAY,
    )

    // When: 다시 온라인이 되어 서버에서 새 일정(6.28 종강)을 받는다
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({
        schedule: {
          first_start: '03.02',
          first_end: '06.28',
          second_start: '09.01',
          second_end: '12.22',
        },
      }),
    })

    const tab = await openNewTab({ showNotice: false })
    await settleSession()

    // Then: 화면의 카운트다운과 localStorage 저장본이 모두 6.28로 바뀐다
    expect(screen.getByText(/1학기 종강까지\.\.\. \(6\.28\)/)).toBeInTheDocument()
    expect(loadScheduleCache(Date.now())).toEqual({
      first_start: '03.02',
      first_end: '06.28',
      second_start: '09.01',
      second_end: '12.22',
    })
    tab.unmount()
  })
})

describe('O8. 처음 설치하고 바로 오프라인인 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('저장된 데이터가 없는 상태로 오프라인에서 새 탭을 열면 기존과 같은 네트워크 안내 문구가 보인다', async () => {
    // Given: localStorage가 비어 있고 네트워크 요청이 실패한다
    vi.setSystemTime(new Date('2026-04-15T03:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    // When: 새 탭을 연다 (학식 보기 버튼을 누르기 전 상태)
    const tab = await openNewTab({ showNotice: true, showMeal: true, mealOn: false })
    await settleSession()

    // Then: 종강 시계는 네트워크 안내 문구를, 공지사항은 실패 문구를 보여주고, 학식 창은 열기 전이므로 숨겨져 있다
    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
    expect(screen.getByText('공지사항을 불러오지 못했습니다.')).toBeInTheDocument()
    const mealContainer = tab.container.querySelector('.mealtable-container')
    expect(mealContainer).toBeInTheDocument()
    expect(mealContainer).not.toHaveClass('appear')
    expect(screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('O9. 저장본이 깨졌거나 localStorage를 못 쓰는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('저장본 JSON이 깨져 있어도 화면이 죽지 않고 온라인이면 정상으로 보인다', async () => {
    // Given: React Query 캐시와 학사일정 저장본 모두 깨진 문자열을 넣어 둔다
    vi.setSystemTime(new Date('2026-04-15T03:00:00Z'))
    window.localStorage.setItem('REACT_QUERY_OFFLINE_CACHE', '{broken-json')
    window.localStorage.setItem(SCHEDULE_CACHE_KEY, '{corrupted-schedule')
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({ noticeTitle: '정상 복구 공지' }),
    })

    // When: 새 탭을 연다
    const tab = await openNewTab()
    await settleSession()

    // Then: 화면이 죽지 않고 서버 데이터로 종강 시계와 공지사항이 정상 표시된다
    expect(screen.getByText(/1학기 종강까지\.\.\. \(6\.21\)/)).toBeInTheDocument()
    expect(screen.getByText('정상 복구 공지')).toBeInTheDocument()
    tab.unmount()
  })

  it('localStorage 읽기와 쓰기가 모두 실패해도 학교 데이터 요청이 실패하지 않고 정상으로 보인다', async () => {
    // Given: localStorage의 getItem/setItem/removeItem이 모두 예외를 던지도록 만든다
    vi.setSystemTime(new Date('2026-04-15T03:00:00Z'))
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    mockAxiosGet.mockResolvedValueOnce({
      data: createSampleSchoolData({ noticeTitle: '스토리지 차단 환경 공지' }),
    })

    // When: 새 탭을 연다
    const tab = await openNewTab()
    await settleSession()

    // Then: 저장 실패가 요청을 실패시키지 않고 화면이 정상으로 보인다
    expect(screen.getByText(/1학기 종강까지\.\.\. \(6\.21\)/)).toBeInTheDocument()
    expect(screen.getByText('스토리지 차단 환경 공지')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('O10. 공지사항·열람실·학식을 불러오지 못한 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('세 카드 모두 제목이 남아 있고 같은 스타일 클래스와 role="status"의 안내 문구가 보인다', async () => {
    // Given: 공지사항·열람실은 캐시 없이 오프라인 실패 상태로, 학식은 지난주 캐시만 있는 오프라인 실패 상태로 준비한다
    vi.setSystemTime(new Date('2026-04-13T09:00:00Z')) // 월요일 18:00 KST
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    // When: 캐시가 없는 상태에서 새 탭을 열어 공지사항과 열람실 카드가 실패한다
    const tabEmpty = await openNewTab({ showNotice: true, showLibrary: true, showMeal: false })
    await settleSession()

    // Then: 공지사항·열람실 카드 모두 제목이 남아 있고, 공용 스타일(.card-status-message)과 role="status"를 쓴다
    expect(screen.getByText('⦁ 공지사항')).toBeInTheDocument()
    expect(screen.getByText('⦁ 실시간 열람실 여석')).toBeInTheDocument()

    const noticeMsg = screen.getByText('공지사항을 불러오지 못했습니다.')
    const libraryMsg = screen.getByText('열람실 여석을 불러오지 못했습니다.')
    expect(noticeMsg).toHaveAttribute('role', 'status')
    expect(libraryMsg).toHaveAttribute('role', 'status')
    expect(noticeMsg).toHaveClass('card-status-message')
    expect(libraryMsg).toHaveClass('card-status-message')
    expect(libraryMsg).not.toHaveClass('seats-error')
    expect(tabEmpty.container.querySelector('.Notice-table-container')).toHaveClass('notice-empty')
    expect(tabEmpty.container.querySelector('.seats-main-container')).toHaveClass('seats-empty')
    tabEmpty.unmount()

    // When: 토요일에 학식을 받아 둔 뒤 다음 주 월요일에 오프라인으로 새 탭을 연다
    vi.setSystemTime(new Date('2026-04-11T03:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({ data: createSampleSchoolData() })
    const tabPrevWeek = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()
    tabPrevWeek.unmount()

    vi.setSystemTime(new Date('2026-04-13T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))
    const tabNewWeek = await openNewTab({ showNotice: false, showMeal: true })
    await settleSession()

    // Then: 학식 카드도 제목이 남아 있고, 공지사항·열람실과 동일한 클래스와 role="status"로 안내 문구를 보여준다
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    const mealMsg = screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')
    expect(mealMsg).toHaveAttribute('role', 'status')
    expect(mealMsg).toHaveClass('card-status-message')
    expect(mealMsg.className).toBe(noticeMsg.className)
    expect(mealMsg.className).toBe(libraryMsg.className)
    tabNewWeek.unmount()
  })
})

describe('O11. 학식 데이터가 없는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  async function openMealToggleTab() {
    vi.resetModules()
    const [
      { QueryClient },
      { PersistQueryClientProvider },
      { default: useSettingStore },
      { queryClient: baseQueryClient, persistOptions },
      { default: MealTable },
    ] = await Promise.all([
      import('@tanstack/react-query'),
      import('@tanstack/react-query-persist-client'),
      import('./store/useSettingStore'),
      import('./queryClient.js'),
      import('./components/MealTable/MealTable'),
    ])

    useSettingStore.setState({ selectedCampus: 'SEOUL' })

    const client = new QueryClient({
      defaultOptions: baseQueryClient.getDefaultOptions(),
    })

    function MealToggleHarness() {
      const [mealOn, setMealOn] = useState(false)
      return (
        <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
          <button type="button" onClick={() => setMealOn((prev) => !prev)}>
            🍽️ 학식 보기
          </button>
          <MealTable mealOn={mealOn} />
        </PersistQueryClientProvider>
      )
    }

    return render(<MealToggleHarness />)
  }

  it('데이터 없음 + 오프라인 상태에서 학식 보기를 누르면 제목과 안내 문구가 보인다', async () => {
    // Given: 처음 설치해 캐시가 비어 있고 네트워크 요청이 실패한다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tab = await openMealToggleTab()
    await settleSession()

    // 버튼을 누르기 전에는 보이지 않는다
    const mealBox = tab.container.querySelector('.mealtable-container')
    expect(mealBox).not.toHaveClass('appear')

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 학식 창이 열리며 제목과 안내 문구가 보인다
    expect(mealBox).toHaveClass('appear')
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
    expect(status).toHaveClass('card-status-message')
    tab.unmount()
  })

  it('불러오는 중 상태에서 학식 보기를 누르면 제목과 불러오는 중 문구가 보인다', async () => {
    // Given: 캐시가 비어 있고 네트워크 요청이 아직 응답하지 않는다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockReturnValue(new Promise(() => {}))

    const tab = await openMealToggleTab()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    // 버튼을 누르기 전에는 보이지 않는다
    const mealBox = tab.container.querySelector('.mealtable-container')
    expect(mealBox).not.toHaveClass('appear')

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 학식 창이 열리며 제목과 불러오는 중 문구가 보인다
    expect(mealBox).toHaveClass('appear')
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('학식 정보를 불러오는 중입니다.')
    expect(status).toHaveClass('card-status-message')
    tab.unmount()
  })

  it('서버가 200에 빈 meals([])을 준 경우 학식 보기를 누르면 제목과 안내 문구가 보인다', async () => {
    // Given: 서버가 HTTP 200에 빈 학식 배열(meals: [])을 반환한다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: {
        ...createSampleSchoolData(),
        meals: [],
      },
    })

    const tab = await openMealToggleTab()
    await settleSession()

    // 버튼을 누르기 전에는 보이지 않는다
    const mealBox = tab.container.querySelector('.mealtable-container')
    expect(mealBox).not.toHaveClass('appear')

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 빈 창 대신 제목과 안내 문구가 보인다
    expect(mealBox).toHaveClass('appear')
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
    expect(status).toHaveClass('card-status-message')
    tab.unmount()
  })
})

describe('P1. 처음 설치했고 브라우저가 오프라인인 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('실제 onlineManager.setOnline(false) 상태에서 새 탭을 열면 종강 시계·공지사항·열람실·학식 모두 안내 문구가 보인다', async () => {
    // Given: 처음 설치해 저장본이 없고 브라우저가 실제 오프라인(onlineManager.setOnline(false)) 상태다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))

    // When: 새 탭을 연다
    const tab = await openNewTab({
      showNotice: true,
      showLibrary: true,
      showMeal: true,
      mealOn: true,
      online: false,
    })
    await settleSession()

    // Then: 요청이 paused 상태가 되어도 종강 시계, 공지사항, 열람실, 학식 모두 안내 문구가 보인다
    expect(tab.client.getQueryState(['schoolData', 'SEOUL'])?.fetchStatus).toBe('paused')
    expect(tab.client.getQueryState(['schoolNameForLibrary', 'SEOUL'])?.fetchStatus).toBe('paused')
    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
    expect(screen.getByText('공지사항을 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByText('열람실 여석을 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')).toBeInTheDocument()
    expect(mockAxiosGet).not.toHaveBeenCalled()

    tab.onlineManager.setOnline(true)
    tab.unmount()
  })
})

describe('P2. 오프라인이었다가 다시 연결된 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('P1 오프라인 상태에서 다시 연결되면 안내 문구가 사라지고 새 데이터가 보인다', async () => {
    // Given: 처음 설치해 브라우저가 오프라인인 P1 상태다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockImplementation((url) => {
      if (url.includes('/api/library')) {
        return Promise.resolve({
          data: {
            data: {
              list: [{ id: 1, name: '제1열람실', seats: { available: 42, total: 100 } }],
            },
          },
        })
      }
      return Promise.resolve({
        data: createSampleSchoolData({
          noticeTitle: '재연결 후 새 공지',
          wednesdayMenu: '재연결 후 수요일 돈까스',
        }),
      })
    })

    const tab = await openNewTab({
      showNotice: true,
      showLibrary: true,
      showMeal: true,
      mealOn: true,
      online: false,
    })
    await settleSession()

    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
    expect(screen.getByText('공지사항을 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByText('열람실 여석을 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')).toBeInTheDocument()

    // When: 브라우저가 다시 온라인으로 연결된다
    act(() => {
      tab.onlineManager.setOnline(true)
    })
    await settleSession()

    // Then: 안내 문구가 사라지고 종강 시계·공지·열람실·학식 새 데이터가 보인다
    expect(screen.queryByText('네트워크 연결을 확인해주세요.')).not.toBeInTheDocument()
    expect(screen.queryByText('공지사항을 불러오지 못했습니다.')).not.toBeInTheDocument()
    expect(screen.queryByText('열람실 여석을 불러오지 못했습니다.')).not.toBeInTheDocument()
    expect(screen.queryByText('이번 주 학식 정보를 불러오지 못했습니다.')).not.toBeInTheDocument()

    expect(screen.getByText(/1학기 종강까지\.\.\. \(6\.21\)/)).toBeInTheDocument()
    expect(screen.getByText('재연결 후 새 공지')).toBeInTheDocument()
    expect(screen.getByText('제1열람실')).toBeInTheDocument()
    expect(screen.getByText('재연결 후 수요일 돈까스')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('P3. 3월 1일이고 지난 학년도 저장본만 있으며 브라우저가 오프라인인 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('3월 1일에 지난 학년도 저장본만 있는 상태로 브라우저 오프라인에서 새 탭을 열면 네트워크 안내 문구가 보인다', async () => {
    // Given: 2025년 12월에 받은 지난 학년도 저장본만 있고 현재는 2026년 3월 1일이며 브라우저가 오프라인이다
    saveScheduleCache(
      {
        first_start: '03.02',
        first_end: '06.21',
        second_start: '09.01',
        second_end: '12.20',
      },
      new Date('2025-12-10T03:00:00Z').getTime(),
    )
    vi.setSystemTime(new Date('2026-02-28T15:00:01Z')) // 2026-03-01 00:00:01 KST

    // When: 새 탭을 연다
    const tab = await openNewTab({ showNotice: false, online: false })
    await settleSession()

    // Then: 지난 학년도 저장본을 쓰지 않고 네트워크 안내 문구가 보인다
    expect(tab.client.getQueryState(['schoolData', 'SEOUL'])?.fetchStatus).toBe('paused')
    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
    expect(screen.queryByText(/개강까지|종강까지/)).not.toBeInTheDocument()

    tab.onlineManager.setOnline(true)
    tab.unmount()
  })
})

describe('P5. 오프라인인 채로 탭을 열었다가 online 이벤트만 받은 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('안내 문구가 나온 뒤 online 이벤트가 오면 새로고침 없이 새 데이터가 보인다', async () => {
    // Given: 오프라인인 채로 탭을 열어 요청이 세 번 재시도 끝에 실패해 안내 문구가 나왔고 offline 이벤트는 없었다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tab = await openNewTab({
      showNotice: true,
      showLibrary: true,
      useAppClient: true,
    })
    await settleSession()

    expect(tab.onlineManager.isOnline()).toBe(true)
    expect(tab.client.getQueryState(['schoolData', 'SEOUL'])?.status).toBe('error')
    expect(screen.getByText('공지사항을 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByText('열람실 여석을 불러오지 못했습니다.')).toBeInTheDocument()

    mockAxiosGet.mockReset()
    mockAxiosGet.mockImplementation((url) => {
      if (url.includes('/api/library')) {
        return Promise.resolve({
          data: {
            data: {
              list: [{ id: 1, name: '제1열람실', seats: { available: 42, total: 100 } }],
            },
          },
        })
      }
      return Promise.resolve({
        data: createSampleSchoolData({ noticeTitle: '재연결 후 새 공지' }),
      })
    })

    // When: 인터넷이 연결되어 window에 online 이벤트가 온다
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await settleSession()

    // Then: 새로고침 없이 안내 문구가 사라지고 새 데이터가 보인다
    expect(screen.queryByText('공지사항을 불러오지 못했습니다.')).not.toBeInTheDocument()
    expect(screen.queryByText('열람실 여석을 불러오지 못했습니다.')).not.toBeInTheDocument()
    expect(screen.getByText('재연결 후 새 공지')).toBeInTheDocument()
    expect(screen.getByText('제1열람실')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('P6. 방금 신선한 데이터를 받은 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('online 이벤트가 와도 신선한 데이터는 다시 요청하지 않는다', async () => {
    // Given: 온라인에서 방금 학교 데이터를 받았다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockResolvedValue({ data: createSampleSchoolData({ noticeTitle: '방금 받은 공지' }) })

    const tab = await openNewTab({ showNotice: true, useAppClient: true })
    await settleSession()

    expect(screen.getByText('방금 받은 공지')).toBeInTheDocument()
    const callsBefore = mockAxiosGet.mock.calls.length
    expect(callsBefore).toBeGreaterThan(0)

    // When: online 이벤트가 온다
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await settleSession()

    // Then: 다시 요청하지 않고 화면은 그대로다
    expect(mockAxiosGet).toHaveBeenCalledTimes(callsBefore)
    expect(screen.getByText('방금 받은 공지')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('P7. navigator.onLine이 잘못 false인 컴퓨터의 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('navigator.onLine이 false여도 요청이 성공하면 새 탭에서 데이터가 정상으로 보인다', async () => {
    // Given: navigator.onLine은 false지만 실제 요청은 성공하는 컴퓨터다(VPN·가상 네트워크)
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    mockAxiosGet.mockResolvedValue({ data: createSampleSchoolData({ noticeTitle: 'VPN 환경 공지' }) })

    // When: 새 탭을 연다
    const tab = await openNewTab({ showNotice: true, useAppClient: true })
    await settleSession()

    // Then: onlineManager를 navigator.onLine으로 맞추지 않으므로 데이터가 정상으로 보인다
    expect(window.navigator.onLine).toBe(false)
    expect(tab.onlineManager.isOnline()).toBe(true)
    expect(screen.getByText('VPN 환경 공지')).toBeInTheDocument()
    expect(screen.queryByText('공지사항을 불러오지 못했습니다.')).not.toBeInTheDocument()
    tab.unmount()
  })
})
