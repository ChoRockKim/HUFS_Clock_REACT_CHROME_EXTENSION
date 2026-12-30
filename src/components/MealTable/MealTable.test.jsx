import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import useData from '../../api/request'
import useSettingStore from '../../store/useSettingStore'
import MealTable from './MealTable'

vi.mock('../../api/request', () => ({
  default: vi.fn(),
}))

// 수요일(2026-04-15 18:00 KST = 09:00 UTC)로 고정해 실행 요일·시간대에 기대지 않도록 한다
const FIXED_WEDNESDAY = new Date('2026-04-15T09:00:00Z')
const LAST_WEEK_FRIDAY = new Date('2026-04-10T03:00:00Z')

const todayMenuName = '테스트 메뉴'
// menus[day - 1] 구조: 수요일(getDay() === 3)은 index 2
const menus = Array.from({ length: 7 }, (_, i) => ({ name: `메뉴${i}`, price: '5000원' }))
menus[2] = { name: todayMenuName, price: '5000원' }

const cachedMealData = {
  meals: [{ time: '중식', menus }],
}

describe('MealTable 오프라인 폴백', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_WEDNESDAY)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('로딩 중이고 캐시가 없으면 제목과 불러오는 중 문구를 보여주고, 열기 전에는 보이지 않는다', () => {
    useData.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      isFetching: true,
      dataUpdatedAt: 0,
    })
    const { container } = render(<MealTable mealOn={false} />)
    const box = container.querySelector('.mealtable-container')
    expect(box).toBeInTheDocument()
    expect(box).not.toHaveClass('appear')
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('학식 정보를 불러오는 중입니다.')
  })

  it('에러가 나고 캐시도 없으면 제목과 이번 주 학식 안내 문구를 보여주고, 열기 전에는 보이지 않는다', () => {
    useData.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
    })
    const { container } = render(<MealTable mealOn={false} />)
    const box = container.querySelector('.mealtable-container')
    expect(box).toBeInTheDocument()
    expect(box).not.toHaveClass('appear')
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
  })

  it('서버가 빈 meals([])을 주면 제목과 이번 주 학식 안내 문구를 보여준다', () => {
    useData.mockReturnValue({
      data: { meals: [] },
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: FIXED_WEDNESDAY.getTime(),
    })
    render(<MealTable mealOn />)
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('이번 주 학식 정보를 불러오지 못했습니다.')
  })

  it('에러가 나도 이번 주 캐시 데이터가 있으면 학식 정보를 그대로 보여준다', () => {
    useData.mockReturnValue({
      data: cachedMealData,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: FIXED_WEDNESDAY.getTime(),
    })
    const { container } = render(<MealTable mealOn />)
    expect(container.querySelector('.mealtable-container')).toBeInTheDocument()
    expect(screen.getByText(todayMenuName)).toBeInTheDocument()
  })

  it('지난주 캐시 데이터이고 갱신 중이면 불러오는 중 문구를 보여준다', () => {
    useData.mockReturnValue({
      data: cachedMealData,
      isLoading: false,
      isError: false,
      isFetching: true,
      dataUpdatedAt: LAST_WEEK_FRIDAY.getTime(),
    })
    render(<MealTable mealOn />)
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByText('학식 정보를 불러오는 중입니다.')).toBeInTheDocument()
    expect(screen.queryByText(todayMenuName)).not.toBeInTheDocument()
  })

  it('지난주 캐시 데이터이고 갱신이 끝났으면 이번 주 학식 안내 문구를 보여준다', () => {
    useData.mockReturnValue({
      data: cachedMealData,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: LAST_WEEK_FRIDAY.getTime(),
    })
    render(<MealTable mealOn />)
    expect(screen.getByText('🍽️ 오늘의 학식')).toBeInTheDocument()
    expect(screen.getByText('이번 주 학식 정보를 불러오지 못했습니다.')).toBeInTheDocument()
    expect(screen.queryByText(todayMenuName)).not.toBeInTheDocument()
  })
})

describe('D8. 학식 가격이 0이면 괄호째 숨긴다', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_WEDNESDAY)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('일반 학식 가격이 "0", 0, "0원", " 0 "이면 이름만 보이고 괄호 가격이 숨겨진다', () => {
    // Given: 글로벌캠퍼스 쉬는 날처럼 가격이 0을 뜻하는 여러 형태로 응답이 왔다
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    const zeroCases = ['0', 0, '0원', ' 0 ', '0 원']
    const mealRows = zeroCases.map((price, idx) => {
      const rowMenus = Array.from({ length: 6 }, () => ({ name: '운영없음', price }))
      return { time: `식당${idx + 1}`, menus: rowMenus }
    })
    useData.mockReturnValue({
      data: { meals: mealRows },
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: FIXED_WEDNESDAY.getTime(),
    })

    // When: 학식 표를 렌더링한다
    const { container } = render(<MealTable mealOn />)

    // Then: 모든 줄에 "운영없음"만 보이고 괄호 가격은 없다
    const menuCells = Array.from(container.querySelectorAll('.meal-menu'))
    expect(menuCells).toHaveLength(zeroCases.length)
    for (const cell of menuCells) {
      expect(cell.textContent).toBe('운영없음')
      expect(cell.querySelector('span')).toBeNull()
    }
  })

  it('"3,500원", "4000", "10원" 같은 0이 아닌 가격은 그대로 보이고 교수회관 줄도 같은 규칙을 따른다', () => {
    // Given: 서울캠퍼스 일반 학식에 0이 아닌 가격("3,500원", "4000", "10원")과 교수회관 가격("0", "7,500원")이 섞여 있다
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    const makeMenus = (name, price) => Array.from({ length: 6 }, () => ({ name, price }))
    useData.mockReturnValue({
      data: {
        meals: [
          { time: '조식', menus: makeMenus('아침정식', '3,500원') },
          { time: '중식', menus: makeMenus('백반', '4000') },
          { time: '간식', menus: makeMenus('음료', '10원') },
        ],
        faculty_meals: [
          { time: '석식1', menus: makeMenus('운영없음', '0') },
          { time: '석식2', menus: makeMenus('교수회관 특식', '7,500원') },
        ],
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: FIXED_WEDNESDAY.getTime(),
    })

    // When: 학식 표를 렌더링한다
    const { container } = render(<MealTable mealOn />)

    // Then: 0이 아닌 가격은 괄호와 함께 보이고 교수회관 가격 "0"은 괄호째 숨겨진다
    const menuTexts = Array.from(container.querySelectorAll('.meal-menu')).map((el) => el.textContent)
    expect(menuTexts).toEqual([
      '아침정식 (3,500원)',
      '백반 (4000)',
      '음료 (10원)',
      '운영없음',
      '교수회관 특식 (7,500원)',
    ])
  })
})
