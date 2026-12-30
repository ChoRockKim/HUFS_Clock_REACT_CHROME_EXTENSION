import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import useData from '../../api/request'
import { saveScheduleCache } from '../../utils/scheduleCache'
import LeftTime from './LeftTime'

vi.mock('../../api/request', () => ({
  default: vi.fn(),
}))

const FIXED_DATE = new Date('2026-04-15T09:00:00Z')

const cachedSchoolData = {
  schedule: {
    first_start: '03.02',
    first_end: '06.21',
    second_start: '09.01',
    second_end: '12.20',
  },
}

describe('LeftTime 오프라인 폴백', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_DATE)
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('로딩 중이고 캐시와 저장본이 모두 없으면 로딩 문구를 보여준다', () => {
    useData.mockReturnValue({ data: undefined, isLoading: true, isError: false })
    render(<LeftTime />)
    expect(screen.getByText('불러오는 중....')).toBeInTheDocument()
  })

  it('로딩 중이어도 유효한 학사일정 저장본이 있으면 바로 종강 시계를 보여준다', () => {
    saveScheduleCache(cachedSchoolData.schedule, FIXED_DATE.getTime())
    useData.mockReturnValue({ data: undefined, isLoading: true, isError: false })
    const { container } = render(<LeftTime />)
    expect(screen.queryByText('불러오는 중....')).not.toBeInTheDocument()
    expect(container.querySelector('.timer-wrapper')).toBeInTheDocument()
    expect(screen.getByText(/1학기 종강까지\.\.\./)).toBeInTheDocument()
  })

  it('에러가 나고 캐시와 저장본이 모두 없으면 네트워크 안내 문구를 보여준다', () => {
    useData.mockReturnValue({ data: undefined, isLoading: false, isError: true })
    render(<LeftTime />)
    expect(screen.getByText('네트워크 연결을 확인해주세요.')).toBeInTheDocument()
  })

  it('에러가 나도 캐시된 데이터가 있으면 에러 문구 대신 카운트다운을 보여준다', () => {
    useData.mockReturnValue({ data: cachedSchoolData, isLoading: false, isError: true })
    const { container } = render(<LeftTime />)
    expect(screen.queryByText('네트워크 연결을 확인해주세요.')).not.toBeInTheDocument()
    expect(container.querySelector('.timer-wrapper')).toBeInTheDocument()
  })
})
