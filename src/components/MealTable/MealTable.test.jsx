import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import useData from '../../api/request'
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
