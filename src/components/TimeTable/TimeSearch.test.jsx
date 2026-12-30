import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import axios from 'axios'
import useSettingStore from '../../store/useSettingStore'
import { deptSeoul, deptGlobal, liberalGlobal } from './deptCode'
import TimeSearch from './TimeSearch'

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
  },
}))

vi.mock('../../api/track', () => ({
  default: vi.fn(),
}))

vi.mock('../../hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

const sampleCourse = {
  c_id: 'A01234',
  c_name: '자료구조',
  professor: '홍길동',
  grade: '2',
  area: '전공',
  credit: '3',
  time: '월 1 2 3',
  capacity: '30/40',
  note: '',
}

beforeEach(() => {
  vi.clearAllMocks()
  useSettingStore.setState({ selectedCampus: 'SEOUL', inCartCourse: [] })
  vi.spyOn(window, 'alert').mockImplementation(() => {})
  vi.spyOn(window, 'open').mockImplementation(() => null)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TimeSearch 연도·학기 자동 기본값', () => {
  it('12월에는 내년 1학기가 기본값이고 연도 목록에 내년부터 7개 연도가 표시된다', () => {
    vi.setSystemTime(new Date(2026, 11, 15))

    render(<TimeSearch />)

    expect(screen.getByText('2027년')).toBeInTheDocument()
    expect(screen.getByText('1학기')).toBeInTheDocument()

    fireEvent.click(screen.getByText('2027년'))
    const options = Array.from(document.querySelectorAll('.input-year-options li')).map((el) => el.textContent)
    expect(options).toEqual(['2027년', '2026년', '2025년', '2024년', '2023년', '2022년', '2021년'])
  })
})

describe('TimeSearch 캠퍼스 기본값과 요청 파라미터', () => {
  it('selectedCampus가 SEOUL이면 서울 기본값과 서울 학과코드로 첫 검색한다', async () => {
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    render(<TimeSearch />)

    expect(screen.getByText('서울')).toBeInTheDocument()
    expect(screen.getByText(deptSeoul[0].name)).toBeInTheDocument()
    expect(screen.getByText('2026년')).toBeInTheDocument()
    expect(screen.getByText('1학기')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledTimes(1)
    })

    expect(axios.post).toHaveBeenCalledWith(
      'https://hufs-clock-api.vercel.app/api/timetable',
      expect.objectContaining({
        year: '2026',
        semester: '1',
        campus: 'H1',
        gubun: '1',
        dept_code: deptSeoul[0].code,
      }),
    )
  })

  it('selectedCampus가 GLOBAL이면 글로벌 기본값과 글로벌 학과코드로 첫 검색한다', async () => {
    vi.setSystemTime(new Date(2026, 8, 10))
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    render(<TimeSearch />)

    expect(screen.getByText('글로벌')).toBeInTheDocument()
    expect(screen.getByText(deptGlobal[0].name)).toBeInTheDocument()
    expect(screen.getByText('2026년')).toBeInTheDocument()
    expect(screen.getByText('2학기')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledTimes(1)
    })

    expect(axios.post).toHaveBeenCalledWith(
      'https://hufs-clock-api.vercel.app/api/timetable',
      expect.objectContaining({
        year: '2026',
        semester: '3',
        campus: 'H2',
        gubun: '1',
        dept_code: deptGlobal[0].code,
      }),
    )
  })

  it('캠퍼스와 영역을 바꿔도 화면의 학과와 실제 요청 dept_code가 일치한다', async () => {
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValue({ data: [] })

    render(<TimeSearch />)

    fireEvent.click(screen.getByText('서울'))
    fireEvent.click(screen.getByText('글로벌'))
    expect(screen.getByText(deptGlobal[0].name)).toBeInTheDocument()

    fireEvent.click(screen.getByText('전공'))
    fireEvent.click(screen.getByText('교양'))
    expect(screen.getByText(liberalGlobal[0].name)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        'https://hufs-clock-api.vercel.app/api/timetable',
        expect.objectContaining({
          campus: 'H2',
          gubun: '2',
          dept_code: liberalGlobal[0].code,
        }),
      )
    })
  })
})

describe('TimeSearch 결과 없음 안내', () => {
  it('검색 전·로딩 중·실패 시에는 안 보이고, 검색 결과가 0개일 때만 안내를 보여준다', async () => {
    let resolvePending
    axios.post.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolvePending = resolve
      }),
    )

    render(<TimeSearch />)

    // 아직 검색하지 않았을 때
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()

    // 로딩 중일 때
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    expect(screen.getByText('로딩 중...')).toBeInTheDocument()
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()

    // 검색 성공 & 결과 0개
    resolvePending({ data: [] })
    await waitFor(() => {
      expect(screen.getByText('검색 결과가 없어요')).toBeInTheDocument()
    })

    // 이후 검색 실패 시에는 안내 문구를 숨긴다
    axios.post.mockRejectedValueOnce(new Error('network error'))
    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith('데이터 불러오기 실패ㅜㅜ')
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()
  })
})

describe('TimeSearch 검색 실패 복구', () => {
  it('검색 실패 후 로딩이 끝나고 다시 검색하면 결과를 정상 표시한다', async () => {
    axios.post
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ data: [sampleCourse] })

    render(<TimeSearch />)

    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith('데이터 불러오기 실패ㅜㅜ')
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '검색' }))

    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()
  })
})

describe('TimeSearch 강의계획서 링크', () => {
  it('검색 후 연도와 학기를 바꿔도 강의계획서 링크는 검색 당시 연도·학기를 유지한다', async () => {
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.post.mockResolvedValueOnce({ data: [sampleCourse] })

    render(<TimeSearch />)

    // 2026년 1학기(code '1')로 검색
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })

    // 검색 결과를 그대로 둔 채 연도와 학기 선택만 변경 (2025년, 2학기)
    fireEvent.click(screen.getByText('2026년'))
    fireEvent.click(screen.getByText('2025년'))
    fireEvent.click(screen.getByText('1학기'))
    fireEvent.click(screen.getByText('2학기'))

    // 기존 검색 결과 클릭 → 강의계획서 버튼 클릭
    fireEvent.click(screen.getByText('자료구조'))
    fireEvent.click(screen.getByRole('button', { name: '강의계획서' }))

    expect(window.open).toHaveBeenCalledWith(
      'https://wis.hufs.ac.kr/src08/jsp/lecture/syllabus.jsp?mode=print&ledg_year=2026&ledg_sessn=1&org_sect=A&lssn_cd=A01234',
    )
  })
})
