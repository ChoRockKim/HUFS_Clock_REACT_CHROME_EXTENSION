import { useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'

const mockAxiosGet = vi.fn()

vi.mock('axios', () => ({
  default: {
    get: (...args) => mockAxiosGet(...args),
  },
}))

vi.mock('../../hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

function createBaseMeals() {
  return [
    {
      time: '중식(11:30~14:00)',
      menus: [
        { name: '월요일 학식 제육', price: '5000원' },
        { name: '화요일 학식 비빔밥', price: '5000원' },
        { name: '수요일 학식 돈까스', price: '5500원' },
        { name: '목요일 학식 김치찌개', price: '5000원' },
        { name: '금요일 학식 카레', price: '5000원' },
        { name: '토요일 학식 우동', price: '4500원' },
      ],
    },
  ]
}

function createFullFacultyMeals() {
  return [
    {
      time: '석식(17:00~18:30)',
      menus: [
        { name: '월요일 교수회관 불고기', price: '7000원' },
        { name: '화요일 교수회관 된장찌개', price: '7000원' },
        { name: '수요일 교수회관 갈비탕', price: '7500원' },
        { name: '목요일 교수회관 삼계탕', price: '8000원' },
        { name: '금요일 교수회관 생선구이', price: '7000원' },
        { name: '토요일 교수회관 특식', price: '7500원' },
      ],
    },
  ]
}

function createSchoolPayload({ meals = createBaseMeals(), faculty_meals } = {}) {
  const payload = {
    notices: [],
    meals,
    schedule: {
      first_start: '03.02',
      first_end: '06.21',
      second_start: '09.01',
      second_end: '12.20',
    },
    timestamp: '2026-04-15T00:00:00',
  }
  if (faculty_meals !== undefined) {
    payload.faculty_meals = faculty_meals
  }
  return payload
}

async function openMealTab({ campus = 'SEOUL' } = {}) {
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
    import('../../store/useSettingStore'),
    import('../../queryClient.js'),
    import('./MealTable'),
  ])

  useSettingStore.setState({ selectedCampus: campus })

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

describe('F1. 오늘 교수회관 석식이 있는 서울 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('학식 보기를 누르면 학식 아래에 교수회관 시간과 오늘 메뉴, 가격이 보인다', async () => {
    // Given: 수요일(2026-04-15 18:00 KST)에 서울 캠퍼스 응답에 학식과 교수회관 석식이 모두 들어 있다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({ faculty_meals: createFullFacultyMeals() }),
    })

    const tab = await openMealTab({ campus: 'SEOUL' })
    await settleSession()

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 학식 아래에 교수회관 석식 줄과 오늘 메뉴·가격이 보이고 동적 높이 클래스가 적용된다
    const box = tab.container.querySelector('.mealtable-container')
    expect(box).toHaveClass('appear')
    expect(box).toHaveClass('has-faculty-meals')

    const rows = Array.from(tab.container.querySelectorAll('.meal-datas'))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('수요일 학식 돈까스')
    expect(rows[1]).toHaveTextContent('⦁ 교수회관 석식(17:00~18:30)')
    expect(rows[1]).toHaveTextContent('수요일 교수회관 갈비탕')
    expect(rows[1]).toHaveTextContent('(7500원)')
    tab.unmount()
  })
})

describe('F2. 오늘만 비어 있는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('오늘 칸이 비어 있거나 공백뿐이면 교수회관 줄과 다른 요일 메뉴가 모두 보이지 않는다', async () => {
    // Given: 수요일(2026-04-15 18:00 KST)에 다른 요일은 메뉴가 있지만 수요일 칸만 빈 문자열과 공백뿐이다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    const menusWithEmptyWed = createFullFacultyMeals()[0].menus.map((item, idx) =>
      idx === 2 ? { name: '', price: '' } : item,
    )
    const menusWithBlankWed = createFullFacultyMeals()[0].menus.map((item, idx) =>
      idx === 2 ? { name: '   ', price: '7000원' } : item,
    )

    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({
        faculty_meals: [
          { time: '석식(17:00~18:30)', menus: menusWithEmptyWed },
          { time: '석식2(17:30~19:00)', menus: menusWithBlankWed },
        ],
      }),
    })

    const tab = await openMealTab({ campus: 'SEOUL' })
    await settleSession()

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 일반 학식 줄만 보이고 교수회관 줄, 운영 정보 없음, 다른 요일 메뉴가 모두 보이지 않는다
    const box = tab.container.querySelector('.mealtable-container')
    expect(box).not.toHaveClass('has-faculty-meals')
    expect(tab.container.querySelectorAll('.meal-datas')).toHaveLength(1)
    expect(screen.getByText('수요일 학식 돈까스')).toBeInTheDocument()
    expect(screen.queryByText(/교수회관/)).not.toBeInTheDocument()
    expect(screen.queryByText('운영 정보 없음')).not.toBeInTheDocument()
    expect(screen.queryByText('월요일 교수회관 불고기')).not.toBeInTheDocument()
    expect(screen.queryByText('목요일 교수회관 삼계탕')).not.toBeInTheDocument()
    tab.unmount()
  })
})

describe('F3. 서버가 아직 배포되지 않았거나 글로벌캠퍼스인 학생 (필드 없음), 그리고 []나 잘못된 형태', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('필드 없음(서울·글로벌), 빈 배열, 잘못된 형태에서도 오류 없이 기존 학식 화면과 동일하게 보인다', async () => {
    // Given: 수요일(2026-04-15 18:00 KST)에 필드 없음, 글로벌, [], 비배열, 깨진 원소 케이스를 준비한다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    const cases = [
      { campus: 'SEOUL', faculty_meals: undefined },
      { campus: 'GLOBAL', faculty_meals: undefined },
      { campus: 'SEOUL', faculty_meals: [] },
      { campus: 'SEOUL', faculty_meals: 'invalid' },
      { campus: 'SEOUL', faculty_meals: { time: '석식' } },
      { campus: 'SEOUL', faculty_meals: [null, { time: '석식', menus: null }] },
    ]

    for (const testCase of cases) {
      window.localStorage.clear()
      mockAxiosGet.mockResolvedValueOnce({
        data: createSchoolPayload({ faculty_meals: testCase.faculty_meals }),
      })

      const tab = await openMealTab({ campus: testCase.campus })
      await settleSession()

      // When: 학식 보기 버튼을 누른다
      fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

      // Then: 오류 없이 학식 메뉴만 보이고 교수회관 줄과 확장 클래스가 없다
      const box = tab.container.querySelector('.mealtable-container')
      expect(box).toHaveClass('appear')
      expect(box).not.toHaveClass('has-faculty-meals')
      expect(screen.getByText('수요일 학식 돈까스')).toBeInTheDocument()
      expect(screen.queryByText(/교수회관/)).not.toBeInTheDocument()
      tab.unmount()
    }
  })
})

describe('F4. 지난주 데이터만 있는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('새 주에 오프라인으로 학식을 열면 지난주 학식과 함께 교수회관 줄도 보이지 않는다', async () => {
    // Given: 토요일(2026-04-11 12:00 KST)에 학식과 교수회관 석식을 모두 받아 로컬에 영속 저장한다
    vi.setSystemTime(new Date('2026-04-11T03:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({ faculty_meals: createFullFacultyMeals() }),
    })

    const tabPrev = await openMealTab({ campus: 'SEOUL' })
    await settleSession()
    tabPrev.unmount()

    // When: 새 주 월요일(2026-04-13 18:00 KST)에 오프라인으로 새 탭을 열고 학식 보기를 누른다
    vi.setSystemTime(new Date('2026-04-13T09:00:00Z'))
    mockAxiosGet.mockRejectedValue(new Error('Network Error'))

    const tabNew = await openMealTab({ campus: 'SEOUL' })
    await settleSession()
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 지난주 학식·교수회관 줄 모두 숨겨지고 안내 문구만 보인다
    const box = tabNew.container.querySelector('.mealtable-container')
    expect(box).not.toHaveClass('has-faculty-meals')
    expect(screen.getByRole('status')).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
    expect(screen.queryByText(/교수회관/)).not.toBeInTheDocument()
    expect(screen.queryByText('월요일 교수회관 불고기')).not.toBeInTheDocument()
    tabNew.unmount()
  })
})

describe('F5. 학식은 비었고 교수회관만 있는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('이번 주 학식이 빈 배열이고 교수회관 석식은 있으면 안내 문구와 교수회관 줄을 함께 보여준다', async () => {
    // Given: 수요일(2026-04-15 18:00 KST)에 meals는 빈 배열이고 faculty_meals에는 오늘 석식이 있다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({
        meals: [],
        faculty_meals: createFullFacultyMeals(),
      }),
    })

    const tab = await openMealTab({ campus: 'SEOUL' })
    await settleSession()

    // When: 학식 보기 버튼을 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 학식 안내 문구와 교수회관 석식 줄이 함께 보인다
    const box = tab.container.querySelector('.mealtable-container')
    expect(box).toHaveClass('has-faculty-meals')
    expect(screen.getByRole('status')).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
    expect(screen.getByText('⦁ 교수회관 석식(17:00~18:30)')).toBeInTheDocument()
    expect(screen.getByText('수요일 교수회관 갈비탕')).toBeInTheDocument()
    expect(screen.getByText('(7500원)')).toBeInTheDocument()
    tab.unmount()
  })
})

describe('F6. 일요일과 토요일', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('일요일은 교수회관 줄이 없고 토요일은 6번째 칸을 표시한다', async () => {
    // Given: 월~토 6칸이 모두 채워진 교수회관 석식 데이터를 준비한다
    // When: 일요일(2026-04-12 18:00 KST)에 학식 보기를 누른다
    vi.setSystemTime(new Date('2026-04-12T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({ faculty_meals: createFullFacultyMeals() }),
    })

    const tabSun = await openMealTab({ campus: 'SEOUL' })
    await settleSession()
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 일요일에는 교수회관 줄이 보이지 않는다
    expect(tabSun.container.querySelector('.mealtable-container')).not.toHaveClass('has-faculty-meals')
    expect(screen.queryByText(/교수회관/)).not.toBeInTheDocument()
    tabSun.unmount()

    // When: 토요일(2026-04-18 18:00 KST)에 학식 보기를 누른다
    window.localStorage.clear()
    vi.setSystemTime(new Date('2026-04-18T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({ faculty_meals: createFullFacultyMeals() }),
    })

    const tabSat = await openMealTab({ campus: 'SEOUL' })
    await settleSession()
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 토요일에는 6번째 칸(index 5)의 메뉴와 가격이 보인다
    expect(tabSat.container.querySelector('.mealtable-container')).toHaveClass('has-faculty-meals')
    expect(screen.getByText('⦁ 교수회관 석식(17:00~18:30)')).toBeInTheDocument()
    expect(screen.getByText('토요일 교수회관 특식')).toBeInTheDocument()
    expect(screen.getByText('(7500원)')).toBeInTheDocument()
    tabSat.unmount()
  })
})

describe('P4. 글로벌캠퍼스이고 응답에 faculty_meals가 있는 학생', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    mockAxiosGet.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('글로벌캠퍼스 응답에 faculty_meals가 들어 있어도 교수회관 줄이 보이지 않는다', async () => {
    // Given: 글로벌캠퍼스이고 서버 응답에 이번 주 faculty_meals가 들어 있다
    vi.setSystemTime(new Date('2026-04-15T09:00:00Z'))
    mockAxiosGet.mockResolvedValueOnce({
      data: createSchoolPayload({ faculty_meals: createFullFacultyMeals() }),
    })

    const tab = await openMealTab({ campus: 'GLOBAL' })
    await settleSession()

    // When: 학식 보기를 누른다
    fireEvent.click(screen.getByRole('button', { name: '🍽️ 학식 보기' }))

    // Then: 일반 학식만 보이고 교수회관 줄과 확장 클래스가 없다
    const box = tab.container.querySelector('.mealtable-container')
    expect(box).toHaveClass('appear')
    expect(box).not.toHaveClass('has-faculty-meals')
    expect(screen.getByText('수요일 학식 돈까스')).toBeInTheDocument()
    expect(screen.queryByText(/교수회관/)).not.toBeInTheDocument()
    expect(screen.queryByText('수요일 교수회관 갈비탕')).not.toBeInTheDocument()
    tab.unmount()
  })
})
