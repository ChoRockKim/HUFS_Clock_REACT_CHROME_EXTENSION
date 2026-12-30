import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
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

const overlappingCourse = {
  c_id: 'A05678',
  c_name: '알고리즘',
  professor: '김철수',
  grade: '3',
  area: '전공',
  credit: '3',
  time: '월 2 3 4',
  capacity: '25/40',
  note: '',
}

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function clickSearch() {
  fireEvent.click(screen.getByRole('button', { name: '검색' }))
}

function selectDropdownOption(currentLabel, nextLabel) {
  fireEvent.click(screen.getByText(currentLabel))
  fireEvent.click(screen.getByText(nextLabel))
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

describe('S1. 12월에 다음 학기를 준비하는 학생', () => {
  it('시간표 검색을 열면 내년 1학기가 골라져 있고 연도 목록은 내년부터 7개다', () => {
    // How: 날짜를 2026년 12월 15일로 고정한다
    vi.setSystemTime(new Date(2026, 11, 15))

    // When: 시간표 검색을 연다
    render(<TimeSearch />)

    // Then: 내년 1학기가 골라져 있고 연도 목록은 내년부터 7개다
    expect(screen.getByText('2027년')).toBeInTheDocument()
    expect(screen.getByText('1학기')).toBeInTheDocument()

    fireEvent.click(screen.getByText('2027년'))
    const options = Array.from(document.querySelectorAll('.input-year-options li')).map((el) => el.textContent)
    expect(options).toEqual(['2027년', '2026년', '2025년', '2024년', '2023년', '2022년', '2021년'])
  })
})

describe('S2. 글로벌캠퍼스 학생', () => {
  it('글로벌캠퍼스 설정으로 열자마자 검색하면 글로벌(H2)과 글로벌 학과코드로 요청한다', async () => {
    // How: 날짜를 2026년 9월 10일로 고정하고 GLOBAL 캠퍼스 설정과 빈 응답을 준비한다
    vi.setSystemTime(new Date(2026, 8, 10))
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    // When: 시간표 검색을 열자마자 검색한다
    render(<TimeSearch />)
    expect(screen.getByText('글로벌')).toBeInTheDocument()
    expect(screen.getByText(deptGlobal[0].name)).toBeInTheDocument()
    expect(screen.getByText('2026년')).toBeInTheDocument()
    expect(screen.getByText('2학기')).toBeInTheDocument()
    clickSearch()

    // Then: 글로벌(H2)과 글로벌 첫 학과코드로 요청한다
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

  it('서울캠퍼스 설정으로 열자마자 검색하면 서울(H1)과 서울 학과코드로 요청한다', async () => {
    // How: 날짜를 2026년 3월 10일로 고정하고 SEOUL 캠퍼스 설정과 빈 응답을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    // When: 시간표 검색을 열자마자 검색한다
    render(<TimeSearch />)
    expect(screen.getByText('서울')).toBeInTheDocument()
    expect(screen.getByText(deptSeoul[0].name)).toBeInTheDocument()
    expect(screen.getByText('2026년')).toBeInTheDocument()
    expect(screen.getByText('1학기')).toBeInTheDocument()
    clickSearch()

    // Then: 서울(H1)과 서울 첫 학과코드로 요청한다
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

  it('캠퍼스와 영역을 바꿔도 화면의 학과와 실제 요청 dept_code가 일치한다', async () => {
    // How: 날짜를 2026년 3월 10일로 고정하고 SEOUL 캠퍼스로 시작한다
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValue({ data: [] })
    render(<TimeSearch />)

    // When: 캠퍼스를 글로벌로, 영역을 교양으로 바꾼 뒤 검색한다
    selectDropdownOption('서울', '글로벌')
    expect(screen.getByText(deptGlobal[0].name)).toBeInTheDocument()

    selectDropdownOption('전공', '교양')
    expect(screen.getByText(liberalGlobal[0].name)).toBeInTheDocument()

    clickSearch()

    // Then: 화면에 보이는 글로벌 교양 학과와 동일한 dept_code로 요청한다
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

describe('S3. 없는 과목명을 검색한 학생', () => {
  it('결과가 0개일 때만 "검색 결과가 없어요"가 보이고 검색 전·로딩 중·실패 때는 안 보인다', async () => {
    // How: 첫 검색은 대기 상태로 두고 두 번째 검색은 실패하도록 준비한다
    const pendingSearch = createDeferred()
    axios.post
      .mockReturnValueOnce(pendingSearch.promise)
      .mockRejectedValueOnce(new Error('network error'))

    render(<TimeSearch />)

    // Then: 아직 검색하지 않았을 때는 안내 문구가 안 보인다
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()

    // When: 검색을 시작해 로딩 중 상태가 된다
    clickSearch()

    // Then: 로딩 중에는 "로딩 중..."만 보이고 결과 없음 안내가 안 보인다
    expect(screen.getByText('로딩 중...')).toBeInTheDocument()
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()

    // When: 결과가 0개로 도착한다
    pendingSearch.resolve({ data: [] })

    // Then: "검색 결과가 없어요"가 보인다
    await waitFor(() => {
      expect(screen.getByText('검색 결과가 없어요')).toBeInTheDocument()
    })

    // When: 다시 검색했는데 실패한다
    clickSearch()

    // Then: 실패 시에는 로딩과 결과 없음 안내가 모두 보이지 않는다
    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith('데이터 불러오기 실패ㅜㅜ')
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()
    expect(screen.queryByText('검색 결과가 없어요')).not.toBeInTheDocument()
  })
})

describe('S4. 학교 서버가 잠깐 죽었을 때 검색한 학생', () => {
  it('검색이 실패하면 로딩이 끝나고 다시 검색하면 결과가 나온다', async () => {
    // How: 첫 번째 요청은 실패하고 두 번째 요청은 강의를 반환하도록 준비한다
    axios.post
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ data: [sampleCourse] })
    render(<TimeSearch />)

    // When: 첫 검색이 실패한다
    clickSearch()

    // Then: 실패 알림이 뜨고 로딩이 끝난다
    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith('데이터 불러오기 실패ㅜㅜ')
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()

    // When: 다시 검색한다
    clickSearch()

    // Then: 강의 결과가 정상적으로 표시된다
    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()
  })
})

describe('S5. 검색한 뒤 학기 선택만 바꾼 학생', () => {
  it('강의계획서를 누르면 검색했던 연도·학기의 링크가 열린다', async () => {
    // How: 2026년 3월 10일(2026년 1학기) 기준으로 강의를 반환하게 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.post.mockResolvedValueOnce({ data: [sampleCourse] })
    render(<TimeSearch />)

    // When: 2026년 1학기로 검색한 뒤 연도와 학기 선택만 2025년 2학기로 바꾸고 강의계획서를 누른다
    clickSearch()
    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })

    selectDropdownOption('2026년', '2025년')
    selectDropdownOption('1학기', '2학기')

    fireEvent.click(screen.getByText('자료구조'))
    fireEvent.click(screen.getByRole('button', { name: '강의계획서' }))

    // Then: 바꾼 선택이 아니라 검색 당시의 2026년 1학기(code 1) 링크가 열린다
    expect(window.open).toHaveBeenCalledWith(
      'https://wis.hufs.ac.kr/src08/jsp/lecture/syllabus.jsp?mode=print&ledg_year=2026&ledg_sessn=1&org_sect=A&lssn_cd=A01234',
    )
  })
})

describe('S6. 시간표를 짜는 학생', () => {
  it('강의를 담고 시간이 겹치는 다른 강의도 담으려 하면 첫 강의만 담기고 겹치는 강의는 막힌다', async () => {
    // How: 시간이 겹치는 두 강의를 검색 결과로 준비한다
    axios.post.mockResolvedValueOnce({ data: [sampleCourse, overlappingCourse] })
    render(<TimeSearch />)
    clickSearch()
    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })

    // When: 첫 번째 강의를 담고 시간이 겹치는 두 번째 강의도 담으려 한다
    fireEvent.click(screen.getByText('자료구조'))
    fireEvent.click(screen.getByRole('button', { name: '신청' }))

    fireEvent.click(screen.getByText('알고리즘'))
    fireEvent.click(screen.getByRole('button', { name: '신청' }))

    // Then: 첫 강의만 장바구니에 담기고 겹치는 강의는 경고와 함께 막힌다
    expect(window.alert).toHaveBeenCalledWith('⚠️ 이미 추가된 강의와 시간이 겹칩니다!')
    expect(useSettingStore.getState().inCartCourse).toEqual([sampleCourse])
  })
})

describe('S7. 마음이 급해 연달아 검색한 학생', () => {
  it('앞 검색의 응답이 뒤 검색보다 늦게 오면 뒤 검색의 결과와 강의계획서 링크가 유지된다', async () => {
    // How: 2026년 12월(기본값 2027년)로 고정하고 2027년 요청이 2024년 요청보다 늦게 끝나게 준비한다
    vi.setSystemTime(new Date(2026, 11, 15))
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    const course2027 = { ...sampleCourse, c_id: 'Y2027', c_name: '2027년 강의' }
    const course2024 = { ...sampleCourse, c_id: 'Y2024', c_name: '2024년 강의' }

    render(<TimeSearch />)

    // When: 2027년으로 검색 후 응답 전에 2024년으로 바꿔 재검색하고, 2024년 결과를 연 상태에서 2027년 응답이 뒤늦게 온다
    clickSearch()
    selectDropdownOption('2027년', '2024년')
    clickSearch()

    secondReq.resolve({ data: [course2024] })
    await waitFor(() => {
      expect(screen.getByText('2024년 강의')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('2024년 강의'))

    await act(async () => {
      firstReq.resolve({ data: [course2027] })
      await firstReq.promise
    })

    // Then: 2024년 목록이 유지되고 열려 있던 강의의 강의계획서 링크도 2024년을 가리킨다
    const listContainer = document.querySelector('.course-list-container')
    expect(within(listContainer).getByText('2024년 강의')).toBeInTheDocument()
    expect(within(listContainer).queryByText('2027년 강의')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '강의계획서' }))
    expect(window.open).toHaveBeenCalledWith(
      'https://wis.hufs.ac.kr/src08/jsp/lecture/syllabus.jsp?mode=print&ledg_year=2024&ledg_sessn=1&org_sect=A&lssn_cd=Y2024',
    )
  })

  it('앞 검색이 뒤 검색보다 늦게 실패해도 알림이 안 뜨고 뒤 검색 결과가 유지된다', async () => {
    // How: 앞 검색은 늦게 실패하고 뒤 검색은 먼저 빈 결과로 성공하도록 준비한다
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    render(<TimeSearch />)

    // When: 연달아 두 번 검색하고 뒤 검색이 먼저 성공한 뒤 앞 검색이 실패한다
    clickSearch()
    clickSearch()

    secondReq.resolve({ data: [] })
    await waitFor(() => {
      expect(screen.getByText('검색 결과가 없어요')).toBeInTheDocument()
    })

    await act(async () => {
      firstReq.reject(new Error('late failure'))
      await firstReq.promise.catch(() => {})
    })

    // Then: 실패 알림이 뜨지 않고 뒤 검색의 결과 없음 상태도 유지된다
    expect(window.alert).not.toHaveBeenCalled()
    expect(screen.getByText('검색 결과가 없어요')).toBeInTheDocument()
  })

  it('앞 검색이 먼저 끝나도 뒤 검색이 진행 중이면 로딩이 유지된다', async () => {
    // How: 두 번의 요청을 모두 대기 상태로 준비한다
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    const course1 = { ...sampleCourse, c_id: 'C1', c_name: '이전 검색 강의' }
    const course2 = { ...sampleCourse, c_id: 'C2', c_name: '마지막 검색 강의' }

    render(<TimeSearch />)

    // When: 연달아 검색하고 앞 검색이 뒤 검색보다 먼저 끝난다
    clickSearch()
    clickSearch()

    await act(async () => {
      firstReq.resolve({ data: [course1] })
      await firstReq.promise
    })

    // Then: 앞 검색 결과는 무시되고 뒤 검색이 끝날 때까지 로딩이 유지된다
    expect(screen.getByText('로딩 중...')).toBeInTheDocument()
    expect(screen.queryByText('이전 검색 강의')).not.toBeInTheDocument()

    // When: 뒤 검색이 끝난다
    secondReq.resolve({ data: [course2] })

    // Then: 로딩이 끝나고 마지막 검색 결과만 표시된다
    await waitFor(() => {
      expect(screen.getByText('마지막 검색 강의')).toBeInTheDocument()
    })
    expect(screen.queryByText('로딩 중...')).not.toBeInTheDocument()
  })
})
