import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Swal from 'sweetalert2'
import TimeTable from './TimeTable'
import TimeSearch from './TimeSearch'
import useSettingStore from '../../store/useSettingStore'

vi.mock('sweetalert2', () => ({
  default: {
    fire: vi.fn(() => Promise.resolve({ isConfirmed: false })),
  },
}))

vi.mock('../../hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

function expectedLegacyColor(c_id) {
  const colors = [
    '#6B4C4C', '#3D6B63', '#3D5F7A', '#7A5C3D', '#4C6B5C',
    '#7A7A3D', '#634C7A', '#3D7A99', '#7A6B4C', '#5C7A4C',
  ]
  let hash = 0
  for (let i = 0; i < c_id.length; i++) {
    hash = ((hash << 5) - hash) + c_id.charCodeAt(i)
    hash = hash & hash
  }
  return colors[Math.abs(hash) % colors.length]
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

describe('M3. 학수번호(c_id)가 없거나 문자열이 아닌 강의가 섞여 있어도 시간표가 안전하게 열린다', () => {
  const mixedCourses = [
    { c_name: '학수번호없음강의', time: '월 1 (101)' },
    { c_id: 12345, c_name: '숫자학수번호강의', time: '화 2 (102)' },
    { c_id: null, c_name: '널학수번호강의', time: '수 3 (103)' },
    { c_id: '', c_name: '빈문자학수번호강의', time: '목 4 (104)' },
    { c_id: 'T01010101', c_name: '자료구조와알고리즘', time: '금 5 (105)' },
  ]

  beforeEach(() => {
    Swal.fire.mockClear()
    useSettingStore.setState({
      selectedCampus: 'SEOUL',
      inCartCourse: mixedCourses,
    })
  })

  afterEach(() => {
    useSettingStore.setState({ inCartCourse: [] })
  })

  it('시간표 렌더링, 삭제 창 열기, 시간표 검색 열기가 크래시 없이 동작하고 저장값과 정상 강의 색이 유지된다', () => {
    // Given: c_id가 없음/숫자/null/빈 문자열인 강의와 정상 강의가 inCartCourse에 섞여 있다
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    // When: 시간표와 시간표 검색을 함께 렌더링하고 c_id가 없는 강의를 클릭해 삭제 창을 연다
    render(
      <QueryClientProvider client={queryClient}>
        <TimeTable />
        <TimeSearch />
      </QueryClientProvider>,
    )

    // Then: 모든 강의가 화면에 표시되고 저장된 inCartCourse는 지워지지 않는다
    for (const course of mixedCourses) {
      expect(screen.getByText(course.c_name)).toBeInTheDocument()
    }
    expect(useSettingStore.getState().inCartCourse).toEqual(mixedCourses)

    // Then: 정상 강의(T01010101)의 배경색은 기존 해시 결과와 동일하다
    const normalCard = screen.getByText('자료구조와알고리즘').closest('.course-card')
    expect(normalCard.style.backgroundColor).toBe(hexToRgb(expectedLegacyColor('T01010101')))

    // When & Then: c_id가 없거나 비문자열인 강의를 눌러도 삭제 창이 오류 없이 열린다
    for (const name of ['학수번호없음강의', '숫자학수번호강의', '널학수번호강의', '빈문자학수번호강의']) {
      fireEvent.click(screen.getByText(name).closest('.course-card'))
    }
    expect(Swal.fire).toHaveBeenCalledTimes(4)
    expect(Swal.fire.mock.calls[0][0].text).toContain('학수번호없음강의')

    // Then: 시간표 검색 UI도 정상적으로 열려 있다
    expect(screen.getByText('시간표 검색')).toBeInTheDocument()
  })
})
