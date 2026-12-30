import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axios from 'axios'
import useSettingStore from '../../store/useSettingStore'
import {
  deptSeoul,
  deptGlobal,
  liberalSeoul,
  liberalGlobal,
  basicSeoul,
  basicGlobal,
} from './deptCode'
import TimeSearch from './TimeSearch'

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

vi.mock('../../api/track', () => ({
  default: vi.fn(),
}))

vi.mock('../../hooks/useStopSwiper', () => ({
  default: () => ({}),
}))

const DEPTS_URL = 'https://hufs-clock-api.vercel.app/api/timetable/depts'
const TIMETABLE_URL = 'https://hufs-clock-api.vercel.app/api/timetable'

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

function renderTimeSearch() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retryDelay: 0,
      },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <TimeSearch />
    </QueryClientProvider>,
  )
}

function clickSearch() {
  fireEvent.click(screen.getByRole('button', { name: '검색' }))
}

function selectDropdownOption(currentLabel, nextLabel) {
  fireEvent.click(screen.getByText(currentLabel))
  fireEvent.click(screen.getByText(nextLabel))
}

function selectOptionIn(selector, optionText) {
  const container = document.querySelector(selector)
  fireEvent.click(container)
  const list = container.querySelector('ul')
  fireEvent.click(within(list).getByText(optionText))
}

function getSelectedDeptText() {
  return document.querySelector('.input-dept > span').textContent
}

function openDeptDropdown() {
  const container = document.querySelector('.input-dept')
  if (!container.querySelector('.input-dept-options')) {
    fireEvent.click(container)
  }
  return container
}

function getOpenDeptOptions() {
  return Array.from(document.querySelectorAll('.input-dept-options li')).map((el) => el.textContent)
}

// waitFor 안에서 DOM을 클릭(변경)하면 MutationObserver가 무한 재실행되므로,
// 드롭다운을 먼저 열어 두고 waitFor 안에서는 읽기만 수행한다.
async function waitForDeptOptions(assertion) {
  const container = openDeptDropdown()
  try {
    await waitFor(() => {
      assertion(getOpenDeptOptions())
    })
  } finally {
    if (container.querySelector('.input-dept-options')) {
      fireEvent.click(container)
    }
  }
}

function readDeptOptions() {
  const container = openDeptDropdown()
  const names = getOpenDeptOptions()
  fireEvent.click(container)
  return names
}

beforeEach(() => {
  vi.clearAllMocks()
  useSettingStore.setState({ selectedCampus: 'SEOUL', inCartCourse: [] })
  axios.get.mockResolvedValue({ data: {} })
  vi.spyOn(window, 'alert').mockImplementation(() => {})
  vi.spyOn(window, 'open').mockImplementation(() => null)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('S1. 12월에 다음 학기를 준비하는 학생', () => {
  it('시간표 검색을 열면 내년 1학기가 골라져 있고 연도 목록은 내년부터 3개다', () => {
    // Given: 날짜를 2026년 12월 15일로 고정한다
    vi.setSystemTime(new Date(2026, 11, 15))

    // When: 시간표 검색을 연다
    renderTimeSearch()

    // Then: 내년 1학기가 골라져 있고 연도 목록은 내년부터 3개다
    expect(screen.getByText('2027년')).toBeInTheDocument()
    expect(screen.getByText('1학기')).toBeInTheDocument()

    fireEvent.click(screen.getByText('2027년'))
    const options = Array.from(document.querySelectorAll('.input-year-options li')).map((el) => el.textContent)
    expect(options).toEqual(['2027년', '2026년', '2025년'])
  })
})

describe('S2. 글로벌캠퍼스 학생', () => {
  it('글로벌캠퍼스 설정으로 열자마자 검색하면 글로벌(H2)과 글로벌 학과코드로 요청한다', async () => {
    // Given: 날짜를 2026년 9월 10일로 고정하고 GLOBAL 캠퍼스 설정과 빈 응답을 준비한다
    vi.setSystemTime(new Date(2026, 8, 10))
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    // When: 시간표 검색을 열자마자 검색한다
    renderTimeSearch()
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
      TIMETABLE_URL,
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
    // Given: 날짜를 2026년 3월 10일로 고정하고 SEOUL 캠퍼스 설정과 빈 응답을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValueOnce({ data: [] })

    // When: 시간표 검색을 열자마자 검색한다
    renderTimeSearch()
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
      TIMETABLE_URL,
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
    // Given: 날짜를 2026년 3월 10일로 고정하고 SEOUL 캠퍼스로 시작한다
    vi.setSystemTime(new Date(2026, 2, 10))
    useSettingStore.setState({ selectedCampus: 'SEOUL' })
    axios.post.mockResolvedValue({ data: [] })
    renderTimeSearch()

    // When: 캠퍼스를 글로벌로, 영역을 교양으로 바꾼 뒤 검색한다
    selectDropdownOption('서울', '글로벌')
    expect(getSelectedDeptText()).toBe(deptGlobal[0].name)

    selectDropdownOption('전공', '교양')
    expect(getSelectedDeptText()).toBe('전체')
    expect(liberalGlobal[0]).toEqual({ name: '전체', code: '3%' })

    clickSearch()

    // Then: 화면에 보이는 글로벌 교양 첫 항목(전체)과 동일한 dept_code(3%)로 요청한다
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          campus: 'H2',
          gubun: '2',
          dept_code: '3%',
        }),
      )
    })
  })
})

describe('S3. 없는 과목명을 검색한 학생', () => {
  it('결과가 0개일 때만 "검색 결과가 없어요"가 보이고 검색 전·로딩 중·실패 때는 안 보인다', async () => {
    // Given: 첫 검색은 대기 상태로 두고 두 번째 검색은 실패하도록 준비한다
    const pendingSearch = createDeferred()
    axios.post
      .mockReturnValueOnce(pendingSearch.promise)
      .mockRejectedValueOnce(new Error('network error'))

    renderTimeSearch()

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
    // Given: 첫 번째 요청은 실패하고 두 번째 요청은 강의를 반환하도록 준비한다
    axios.post
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ data: [sampleCourse] })
    renderTimeSearch()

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
    // Given: 2026년 3월 10일(2026년 1학기) 기준으로 강의를 반환하게 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.post.mockResolvedValueOnce({ data: [sampleCourse] })
    renderTimeSearch()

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
    // Given: 시간이 겹치는 두 강의를 검색 결과로 준비한다
    axios.post.mockResolvedValueOnce({ data: [sampleCourse, overlappingCourse] })
    renderTimeSearch()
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
    // Given: 2026년 12월(기본값 2027년)로 고정하고 2027년 요청이 2025년 요청보다 늦게 끝나게 준비한다
    vi.setSystemTime(new Date(2026, 11, 15))
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    const course2027 = { ...sampleCourse, c_id: 'Y2027', c_name: '2027년 강의' }
    const course2025 = { ...sampleCourse, c_id: 'Y2025', c_name: '2025년 강의' }

    renderTimeSearch()

    // When: 2027년으로 검색 후 응답 전에 2025년으로 바꿔 재검색하고, 2025년 결과를 연 상태에서 2027년 응답이 뒤늦게 온다
    clickSearch()
    selectDropdownOption('2027년', '2025년')
    clickSearch()

    secondReq.resolve({ data: [course2025] })
    await waitFor(() => {
      expect(screen.getByText('2025년 강의')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('2025년 강의'))

    await act(async () => {
      firstReq.resolve({ data: [course2027] })
      await firstReq.promise
    })

    // Then: 2025년 목록이 유지되고 열려 있던 강의의 강의계획서 링크도 2025년을 가리킨다
    const listContainer = document.querySelector('.course-list-container')
    expect(within(listContainer).getByText('2025년 강의')).toBeInTheDocument()
    expect(within(listContainer).queryByText('2027년 강의')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '강의계획서' }))
    expect(window.open).toHaveBeenCalledWith(
      'https://wis.hufs.ac.kr/src08/jsp/lecture/syllabus.jsp?mode=print&ledg_year=2025&ledg_sessn=1&org_sect=A&lssn_cd=Y2025',
    )
  })

  it('앞 검색이 뒤 검색보다 늦게 실패해도 알림이 안 뜨고 뒤 검색 결과가 유지된다', async () => {
    // Given: 앞 검색은 늦게 실패하고 뒤 검색은 먼저 빈 결과로 성공하도록 준비한다
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    renderTimeSearch()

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
    // Given: 두 번의 요청을 모두 대기 상태로 준비한다
    const firstReq = createDeferred()
    const secondReq = createDeferred()
    axios.post
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)

    const course1 = { ...sampleCourse, c_id: 'C1', c_name: '이전 검색 강의' }
    const course2 = { ...sampleCourse, c_id: 'C2', c_name: '마지막 검색 강의' }

    renderTimeSearch()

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

describe('D1. 새 모듈 강의를 찾는 글로벌 학생', () => {
  it('2027년 1학기 전공 목록을 열면 서버가 준 모듈이 보이고 고르면 그 코드로 검색된다', async () => {
    // Given: 2026년 12월(2027년 1학기) 글로벌 학생 설정과 서버 신규 모듈 응답을 준비한다
    vi.setSystemTime(new Date(2026, 11, 15))
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    axios.get.mockResolvedValue({
      data: {
        major: [
          { name: 'AI데이터융합전공', code: 'A9A01' },
          { name: '2027신규융합모듈', code: 'NEW27' },
        ],
        liberal: [],
        basic: [],
      },
    })
    axios.post.mockResolvedValueOnce({ data: [] })

    // When: 2027년 1학기 전공 목록을 열어 서버가 준 새 모듈을 고르고 검색한다
    renderTimeSearch()

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledWith(`${DEPTS_URL}?year=2027&semester=1&campus=H2`)
    })
    await waitForDeptOptions((options) => {
      expect(options).toContain('2027신규융합모듈')
    })

    selectOptionIn('.input-dept', '2027신규융합모듈')
    clickSearch()

    // Then: 화면에 새 모듈이 표시되고 해당 코드(NEW27)로 검색 요청된다
    expect(getSelectedDeptText()).toBe('2027신규융합모듈')
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          year: '2027',
          semester: '1',
          campus: 'H2',
          gubun: '1',
          dept_code: 'NEW27',
        }),
      )
    })
  })
})

describe('D2. 지난 학기를 보는 학생', () => {
  it('연도를 2025년으로 바꾸면 2025년 목록을 요청하고 그 목록으로 바뀐다', async () => {
    // Given: 2026년 3월로 고정하고 2026년과 2025년의 서로 다른 서버 목록을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2026&semester=1&campus=H1`) {
        return Promise.resolve({
          data: { major: [{ name: '2026전공A', code: 'M26' }], liberal: [], basic: [] },
        })
      }
      if (url === `${DEPTS_URL}?year=2025&semester=1&campus=H1`) {
        return Promise.resolve({
          data: { major: [{ name: '2025전공B', code: 'M25' }], liberal: [], basic: [] },
        })
      }
      return Promise.resolve({ data: {} })
    })

    renderTimeSearch()
    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('2026전공A')
    })

    // When: 연도를 2025년으로 바꾼다
    selectOptionIn('.input-year', '2025년')

    // Then: 2025년 목록을 요청하고 화면 목록도 2025년 전공으로 바뀐다
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledWith(`${DEPTS_URL}?year=2025&semester=1&campus=H1`)
      expect(getSelectedDeptText()).toBe('2025전공B')
    })
    expect(readDeptOptions()).toEqual(['2025전공B'])
  })
})

describe('D3. 학과를 고르고 학기를 바꾼 학생', () => {
  it('바꾼 학기에도 그 학과 코드가 있으면 이름이 달라져도 유지되고 새 이름과 같은 코드로 검색된다', async () => {
    // Given: 1학기와 2학기에 같은 코드(KEEP01)지만 이름이 조금 바뀐 학과를 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2026&semester=1&campus=H1`) {
        return Promise.resolve({
          data: {
            major: [
              { name: '첫번째전공', code: 'FIRST1' },
              { name: '경제학전공', code: 'KEEP01' },
            ],
            liberal: [],
            basic: [],
          },
        })
      }
      if (url === `${DEPTS_URL}?year=2026&semester=3&campus=H1`) {
        return Promise.resolve({
          data: {
            major: [
              { name: '첫번째전공', code: 'FIRST1' },
              { name: '경제학전공(개편)', code: 'KEEP01' },
            ],
            liberal: [],
            basic: [],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })
    axios.post.mockResolvedValueOnce({ data: [] })

    renderTimeSearch()
    await waitForDeptOptions((options) => {
      expect(options).toContain('경제학전공')
    })

    // When: 경제학전공(KEEP01)을 고른 뒤 2학기로 바꾸고 검색한다
    selectOptionIn('.input-dept', '경제학전공')
    expect(getSelectedDeptText()).toBe('경제학전공')

    selectOptionIn('.input-semester', '2학기')

    // Then: 코드 KEEP01이 유지되어 새 이름이 보이고, 검색 시에도 KEEP01이 전송된다
    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('경제학전공(개편)')
    })

    clickSearch()
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          year: '2026',
          semester: '3',
          dept_code: 'KEEP01',
        }),
      )
    })
  })
})

describe('D4. 없어진 학과를 골라 둔 학생', () => {
  it('바꾼 학기에 그 학과가 없으면 첫 학과로 바뀌고 화면과 요청이 일치한다', async () => {
    // Given: 1학기에만 있는 학과(GONE01)와 2학기의 새 목록을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2026&semester=1&campus=H1`) {
        return Promise.resolve({
          data: {
            major: [
              { name: '1학기첫학과', code: 'S1_FIRST' },
              { name: '폐지예정학과', code: 'GONE01' },
            ],
            liberal: [],
            basic: [],
          },
        })
      }
      if (url === `${DEPTS_URL}?year=2026&semester=3&campus=H1`) {
        return Promise.resolve({
          data: {
            major: [
              { name: '2학기첫학과', code: 'S2_FIRST' },
              { name: '다른학과', code: 'OTHER2' },
            ],
            liberal: [],
            basic: [],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })
    axios.post.mockResolvedValueOnce({ data: [] })

    renderTimeSearch()
    await waitForDeptOptions((options) => {
      expect(options).toContain('폐지예정학과')
    })

    // When: 폐지예정학과를 고른 뒤 2학기로 바꾸고 검색한다
    selectOptionIn('.input-dept', '폐지예정학과')
    selectOptionIn('.input-semester', '2학기')

    // Then: 2학기 첫 학과로 바뀌고 검색 요청 dept_code도 일치한다
    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('2학기첫학과')
    })

    clickSearch()
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          year: '2026',
          semester: '3',
          dept_code: 'S2_FIRST',
        }),
      )
    })
  })
})

describe('D5. 서버가 죽었거나 새 경로가 아직 없을 때', () => {
  it.each([
    ['502 에러', () => axios.get.mockRejectedValue(Object.assign(new Error('502'), { response: { status: 502 } }))],
    ['404 에러', () => axios.get.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))],
    ['네트워크 오류', () => axios.get.mockRejectedValue(new Error('Network Error'))],
    ['형식이 이상한 200 응답', () => axios.get.mockResolvedValue({ data: '<html>unexpected</html>' })],
  ])('%s가 와도 내장 목록이 나오고 alert 없이 검색된다', async (_label, setupMock) => {
    // Given: 목록 API가 실패하거나 이상한 200을 반환하도록 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    setupMock()
    axios.post.mockResolvedValueOnce({ data: [sampleCourse] })

    // When: 시간표 검색을 열고 목록 요청이 끝난 뒤 검색한다
    renderTimeSearch()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalled()
    })

    expect(getSelectedDeptText()).toBe(deptSeoul[0].name)
    clickSearch()

    // Then: alert 없이 내장 목록 첫 항목 코드로 정상 검색된다
    await waitFor(() => {
      expect(screen.getByText('자료구조')).toBeInTheDocument()
    })
    expect(window.alert).not.toHaveBeenCalled()
    expect(axios.post).toHaveBeenCalledWith(
      TIMETABLE_URL,
      expect.objectContaining({
        dept_code: deptSeoul[0].code,
      }),
    )
  })
})

describe('D6. 학기를 빠르게 바꾼 학생', () => {
  it('앞 학기 목록이 늦게 도착해도 마지막에 고른 학기의 목록만 보인다', async () => {
    // Given: 2027년 1학기 요청이 2025년 1학기 요청보다 늦게 끝나도록 준비한다
    vi.setSystemTime(new Date(2026, 11, 15))
    const req2027 = createDeferred()
    const req2025 = createDeferred()
    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2027&semester=1&campus=H1`) return req2027.promise
      if (url === `${DEPTS_URL}?year=2025&semester=1&campus=H1`) return req2025.promise
      return Promise.resolve({ data: {} })
    })

    renderTimeSearch()

    // When: 2027년 요청이 끝나기 전에 2025년으로 바꾸고, 2025년이 먼저 도착한 뒤 2027년이 늦게 도착한다
    selectOptionIn('.input-year', '2025년')

    await act(async () => {
      req2025.resolve({
        data: { major: [{ name: '2025전공만', code: 'Y25_ONLY' }], liberal: [], basic: [] },
      })
      await req2025.promise
    })

    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('2025전공만')
    })

    await act(async () => {
      req2027.resolve({
        data: { major: [{ name: '늦게온2027전공', code: 'Y27_LATE' }], liberal: [], basic: [] },
      })
      await req2027.promise
    })

    // Then: 마지막에 고른 2025년 목록만 유지되고 늦게 온 2027년 목록은 표시되지 않는다
    expect(getSelectedDeptText()).toBe('2025전공만')
    expect(readDeptOptions()).toEqual(['2025전공만'])
  })

  it('다른 학기로 바꿨을 때 새 학기가 로딩 중이면 이전 학기 서버 목록을 그대로 띄우지 않는다', async () => {
    // Given: 2027년은 즉시 서버 목록을 주고 2025년은 대기 상태로 둔다
    vi.setSystemTime(new Date(2026, 11, 15))
    const req2025 = createDeferred()
    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2027&semester=1&campus=H1`) {
        return Promise.resolve({
          data: { major: [{ name: '2027전용전공', code: 'Y27_SPEC' }], liberal: [], basic: [] },
        })
      }
      if (url === `${DEPTS_URL}?year=2025&semester=1&campus=H1`) {
        return req2025.promise
      }
      return Promise.resolve({ data: {} })
    })

    renderTimeSearch()
    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('2027전용전공')
    })

    // When: 연도를 2025년으로 바꾼다 (2025년 응답은 아직 로딩 중)
    selectOptionIn('.input-year', '2025년')

    // Then: 2027년 서버 목록이 남지 않고 내장 목록이 보이며, 2025년 응답 도착 후 2025년 목록으로 바뀐다
    expect(getSelectedDeptText()).toBe(deptSeoul[0].name)
    expect(readDeptOptions()).not.toContain('2027전용전공')

    await act(async () => {
      req2025.resolve({
        data: { major: [{ name: '2025전용전공', code: 'Y25_SPEC' }], liberal: [], basic: [] },
      })
      await req2025.promise
    })

    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('2025전용전공')
    })
  })
})

describe('D7. 교양·기초를 통째로 보려는 학생', () => {
  it('교양과 기초에서 전체를 고르고 검색하면 교양은 3%, 기초는 7%로 요청한다', async () => {
    // Given: 서버가 교양(3%)과 기초(7%)에 전체 항목을 포함한 목록을 주도록 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.get.mockResolvedValue({
      data: {
        major: [{ name: '경영학전공', code: 'ALAA1' }],
        liberal: [
          { name: '전체', code: '3%' },
          { name: '대학외국어', code: '305' },
        ],
        basic: [
          { name: '전체', code: '7%' },
          { name: '영어대학', code: '710' },
        ],
      },
    })
    axios.post.mockResolvedValue({ data: [] })

    renderTimeSearch()
    await waitFor(() => {
      expect(getSelectedDeptText()).toBe('경영학전공')
    })

    // When: 교양으로 바꿔 전체를 고르고 검색한다
    selectOptionIn('.input-area', '교양')
    selectOptionIn('.input-dept', '전체')
    clickSearch()

    // Then: 교양 전체는 gubun 2, dept_code 3%로 요청한다
    await waitFor(() => {
      expect(axios.post).toHaveBeenLastCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          gubun: '2',
          dept_code: '3%',
        }),
      )
    })

    // When: 기초로 바꿔 전체를 고르고 검색한다
    selectOptionIn('.input-area', '기초')
    selectOptionIn('.input-dept', '전체')
    clickSearch()

    // Then: 기초 전체는 gubun 3, dept_code 7%로 요청한다
    await waitFor(() => {
      expect(axios.post).toHaveBeenLastCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          gubun: '3',
          dept_code: '7%',
        }),
      )
    })
  })
})

describe('D8. 아직 공개 안 된 학기를 고른 학생', () => {
  it('전공은 빈 배열, 교양은 전체 하나, 기초는 정상 목록이면 전공·교양은 내장 목록, 기초는 서버 목록을 쓴다', async () => {
    // Given: 전공 빈 배열, 교양 전체 1개, 기초 정상 목록을 반환하는 서버 응답을 준비한다
    vi.setSystemTime(new Date(2026, 11, 15))
    axios.get.mockResolvedValue({
      data: {
        major: [],
        liberal: [{ name: '전체', code: '3%' }],
        basic: [
          { name: '전체', code: '7%' },
          { name: '서버신규기초', code: '799' },
        ],
      },
    })

    // When: 시간표 검색을 열고 전공 → 교양 → 기초를 차례로 확인한다
    renderTimeSearch()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })

    // Then: 전공은 내장 목록을 쓴다
    expect(readDeptOptions()).toEqual(deptSeoul.map((d) => d.name))

    // Then: 교양도 전체만 왔으므로 내장 목록을 쓴다
    selectOptionIn('.input-area', '교양')
    expect(readDeptOptions()).toEqual(liberalSeoul.map((d) => d.name))

    // Then: 기초는 유효 항목이 있으므로 서버 목록을 쓴다
    selectOptionIn('.input-area', '기초')
    expect(readDeptOptions()).toEqual(['전체', '서버신규기초'])
  })
})

describe('D9. 목록이 느리게 오는 학생', () => {
  it('목록이 오기 전에 내장 목록으로 학과를 고르고 검색할 수 있고, 목록이 도착해도 고른 학과가 있으면 유지된다', async () => {
    // Given: 목록 요청을 대기 상태로 두고 검색 요청은 즉시 응답하게 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    const pendingDepts = createDeferred()
    axios.get.mockReturnValue(pendingDepts.promise)
    axios.post.mockResolvedValue({ data: [] })

    renderTimeSearch()

    // When: 서버 목록이 오기 전에 내장 목록에서 경영학전공(ALAA1)을 고르고 검색한다
    selectOptionIn('.input-dept', '경영학전공')
    clickSearch()

    // Then: 내장 목록의 코드(ALAA1)로 즉시 검색된다
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          dept_code: 'ALAA1',
        }),
      )
    })

    // When: 뒤늦게 도착한 서버 목록에 경영학전공(ALAA1)이 다른 순서로 포함되어 있다
    await act(async () => {
      pendingDepts.resolve({
        data: {
          major: [
            { name: '서버첫전공', code: 'SRV01' },
            { name: '경영학전공', code: 'ALAA1' },
          ],
          liberal: [],
          basic: [],
        },
      })
      await pendingDepts.promise
    })

    // Then: 서버 목록이 적용되더라도 사용자가 고른 경영학전공(ALAA1)이 그대로 유지된다
    await waitForDeptOptions((options) => {
      expect(options).toEqual(['서버첫전공', '경영학전공'])
    })
    expect(getSelectedDeptText()).toBe('경영학전공')
  })
})

describe('D10. 서울과 글로벌, 전공·교양·기초 6개 조합', () => {
  it('6개 조합을 바꾸며 검색할 때마다 화면의 학과 이름과 dept_code, campus, gubun 및 목록 요청 파라미터가 일치한다', async () => {
    // Given: 서울(H1)과 글로벌(H2) 각각 전공·교양·기초 서버 목록을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    const serverByCampus = {
      H1: {
        major: [{ name: '서울서버전공', code: 'SM01' }],
        liberal: [
          { name: '전체', code: '3%' },
          { name: '서울서버교양', code: 'SL01' },
        ],
        basic: [
          { name: '전체', code: '7%' },
          { name: '서울서버기초', code: 'SB01' },
        ],
      },
      H2: {
        major: [{ name: '글로벌서버전공', code: 'GM01' }],
        liberal: [
          { name: '전체', code: '3%' },
          { name: '글로벌서버교양', code: 'GL01' },
        ],
        basic: [
          { name: '전체', code: '7%' },
          { name: '글로벌서버기초', code: 'GB01' },
        ],
      },
    }

    axios.get.mockImplementation((url) => {
      if (url === `${DEPTS_URL}?year=2026&semester=1&campus=H1`) {
        return Promise.resolve({ data: serverByCampus.H1 })
      }
      if (url === `${DEPTS_URL}?year=2026&semester=1&campus=H2`) {
        return Promise.resolve({ data: serverByCampus.H2 })
      }
      return Promise.resolve({ data: {} })
    })
    axios.post.mockResolvedValue({ data: [] })

    renderTimeSearch()

    const combinations = [
      { campusLabel: '서울', campusCode: 'H1', areaLabel: '전공', gubun: '1', deptName: '서울서버전공', deptCode: 'SM01' },
      { campusLabel: '서울', campusCode: 'H1', areaLabel: '교양', gubun: '2', deptName: '서울서버교양', deptCode: 'SL01' },
      { campusLabel: '서울', campusCode: 'H1', areaLabel: '기초', gubun: '3', deptName: '서울서버기초', deptCode: 'SB01' },
      { campusLabel: '글로벌', campusCode: 'H2', areaLabel: '전공', gubun: '1', deptName: '글로벌서버전공', deptCode: 'GM01' },
      { campusLabel: '글로벌', campusCode: 'H2', areaLabel: '교양', gubun: '2', deptName: '글로벌서버교양', deptCode: 'GL01' },
      { campusLabel: '글로벌', campusCode: 'H2', areaLabel: '기초', gubun: '3', deptName: '글로벌서버기초', deptCode: 'GB01' },
    ]

    // When & Then: 6개 조합을 차례로 선택·검색하며 목록 요청과 시간표 검색 요청이 모두 일치하는지 검증한다
    for (const combo of combinations) {
      selectOptionIn('.input-campus', combo.campusLabel)
      selectOptionIn('.input-area', combo.areaLabel)

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledWith(
          `${DEPTS_URL}?year=2026&semester=1&campus=${combo.campusCode}`,
        )
      })
      await waitForDeptOptions((options) => {
        expect(options).toContain(combo.deptName)
      })

      selectOptionIn('.input-dept', combo.deptName)
      expect(getSelectedDeptText()).toBe(combo.deptName)

      clickSearch()
      await waitFor(() => {
        expect(axios.post).toHaveBeenLastCalledWith(
          TIMETABLE_URL,
          expect.objectContaining({
            year: '2026',
            semester: '1',
            campus: combo.campusCode,
            gubun: combo.gubun,
            dept_code: combo.deptCode,
          }),
        )
      })
    }

    // 내장 목록의 기초 첫 항목도 서울/글로벌 모두 전체(7%)임을 함께 보장한다
    expect(basicSeoul[0]).toEqual({ name: '전체', code: '7%' })
    expect(basicGlobal[0]).toEqual({ name: '전체', code: '7%' })
  })

  it('교양에서 두 캠퍼스에 모두 있는 코드(305)를 고른 뒤 캠퍼스를 바꾸면 새 목록의 첫 학과로 돌아가고 요청도 일치한다', async () => {
    // Given: 서울과 글로벌 교양 모두 첫 항목 전체(3%)와 공통 코드 대학외국어(305)를 가진 상태로 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.post.mockResolvedValue({ data: [] })
    renderTimeSearch()

    // When: 서울 교양에서 대학외국어(305)를 고른 뒤 캠퍼스를 글로벌로 바꾸고 검색한다
    selectOptionIn('.input-area', '교양')
    selectOptionIn('.input-dept', '대학외국어')
    expect(getSelectedDeptText()).toBe('대학외국어')

    selectOptionIn('.input-campus', '글로벌')
    clickSearch()

    // Then: 305가 글로벌 교양에도 있지만 새 목록의 첫 학과(전체)로 돌아가고 dept_code도 3%로 요청된다
    expect(getSelectedDeptText()).toBe(liberalGlobal[0].name)
    await waitFor(() => {
      expect(axios.post).toHaveBeenLastCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          campus: 'H2',
          gubun: '2',
          dept_code: liberalGlobal[0].code,
        }),
      )
    })
  })

  it('전공에서 첫 번째가 아닌 학과를 고르고 교양으로 갔다가 전공으로 돌아오면 첫 학과가 보이고 요청도 일치한다', async () => {
    // Given: 서울 캠퍼스 전공 내장 목록과 빈 검색 응답을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.post.mockResolvedValue({ data: [] })
    renderTimeSearch()

    // When: 전공에서 첫 번째가 아닌 경영학전공을 고르고 교양으로 바꿨다가 다시 전공으로 돌아와 검색한다
    selectOptionIn('.input-dept', '경영학전공')
    expect(getSelectedDeptText()).toBe('경영학전공')

    selectOptionIn('.input-area', '교양')
    selectOptionIn('.input-area', '전공')
    clickSearch()

    // Then: 이전에 고른 경영학전공이 아니라 전공 첫 학과가 보이고 요청 dept_code도 첫 학과 코드다
    expect(getSelectedDeptText()).toBe(deptSeoul[0].name)
    await waitFor(() => {
      expect(axios.post).toHaveBeenLastCalledWith(
        TIMETABLE_URL,
        expect.objectContaining({
          campus: 'H1',
          gubun: '1',
          dept_code: deptSeoul[0].code,
        }),
      )
    })
  })

  it('4개 학기(1학기·여름학기·2학기·겨울학기)를 각각 고르면 목록 요청과 검색 요청의 semester가 1, 2, 3, 4다', async () => {
    // Given: 2026년 3월 10일(기본값 2026년 1학기)로 고정하고 빈 목록·검색 응답을 준비한다
    vi.setSystemTime(new Date(2026, 2, 10))
    axios.get.mockResolvedValue({ data: {} })
    axios.post.mockResolvedValue({ data: [] })
    renderTimeSearch()

    const semesters = [
      { label: '1학기', code: '1' },
      { label: '여름학기', code: '2' },
      { label: '2학기', code: '3' },
      { label: '겨울학기', code: '4' },
    ]

    // When & Then: 각 학기를 고르고 검색할 때마다 목록 요청과 검색 요청의 semester 코드가 1, 2, 3, 4로 일치한다
    for (const sem of semesters) {
      selectOptionIn('.input-semester', sem.label)

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledWith(
          `${DEPTS_URL}?year=2026&semester=${sem.code}&campus=H1`,
        )
      })

      clickSearch()
      await waitFor(() => {
        expect(axios.post).toHaveBeenLastCalledWith(
          TIMETABLE_URL,
          expect.objectContaining({
            year: '2026',
            semester: sem.code,
          }),
        )
      })
    }
  })
})

describe('D12. 이름이 긴 학과를 고른 학생', () => {
  it('긴 이름의 학과를 목록에서 보고 고르면 목록 항목과 선택된 이름 모두 title 속성으로 전체 이름을 볼 수 있다', () => {
    // Given: 글로벌 캠퍼스 설정으로 시간표 검색을 연다 (긴 이름의 글로벌 모듈이 내장 목록에 포함됨)
    const longDeptName = 'Global English Communication & Strategy Module'
    useSettingStore.setState({ selectedCampus: 'GLOBAL' })
    renderTimeSearch()

    // When: 학과 목록을 열어 긴 이름의 학과를 확인하고 고른다
    const deptBox = document.querySelector('.input-dept')
    fireEvent.click(deptBox)

    const longOption = within(deptBox.querySelector('.input-dept-options')).getByText(longDeptName)
    // Then: 목록의 li에 전체 이름 title 속성이 있다
    expect(longOption).toHaveAttribute('title', longDeptName)

    fireEvent.click(longOption)

    // Then: 고른 뒤 선택 표시 span에도 전체 이름 title 속성이 있다
    const selectedSpan = deptBox.querySelector(':scope > span')
    expect(selectedSpan).toHaveTextContent(longDeptName)
    expect(selectedSpan).toHaveAttribute('title', longDeptName)
  })
})
