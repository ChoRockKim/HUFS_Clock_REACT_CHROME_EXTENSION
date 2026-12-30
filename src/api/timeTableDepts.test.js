import { describe, it, expect, vi, beforeEach } from 'vitest'
import axios from 'axios'
import {
  resolveDeptList,
  resolveAreaDeptList,
  fetchTimeTableDepts,
} from './timeTableDepts'

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}))

const fallbackMajor = [{ name: '내장전공', code: 'M01' }]
const fallbackLiberal = [
  { name: '전체', code: '3%' },
  { name: '내장교양', code: '305' },
]
const fallbackBasic = [
  { name: '전체', code: '7%' },
  { name: '내장기초', code: '710' },
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe('resolveDeptList (단일 영역 목록 선택 규칙)', () => {
  it('유효한 항목이 전체(3%, 7%) 제외 1개 이상이면 정제된 서버 목록을 반환한다', () => {
    const serverList = [
      { name: '전체', code: '3%' },
      { name: '서버교양', code: '305' },
      { name: '', code: '306' },
      { name: '코드없음', code: '' },
      { name: '   ', code: '307' },
      { name: '숫자코드', code: 308 },
      null,
      'invalid',
    ]

    expect(resolveDeptList(serverList, fallbackLiberal)).toEqual([
      { name: '전체', code: '3%' },
      { name: '서버교양', code: '305' },
    ])
  })

  it('배열이 아니거나 비어 있으면 내장 목록을 반환한다', () => {
    expect(resolveDeptList(undefined, fallbackMajor)).toBe(fallbackMajor)
    expect(resolveDeptList(null, fallbackMajor)).toBe(fallbackMajor)
    expect(resolveDeptList({}, fallbackMajor)).toBe(fallbackMajor)
    expect(resolveDeptList('bad', fallbackMajor)).toBe(fallbackMajor)
    expect(resolveDeptList([], fallbackMajor)).toBe(fallbackMajor)
  })

  it('전체(3%, 7%)만 있거나 나머지 항목이 모두 유효하지 않으면 내장 목록을 반환한다', () => {
    expect(resolveDeptList([{ name: '전체', code: '3%' }], fallbackLiberal)).toBe(fallbackLiberal)
    expect(resolveDeptList([{ name: '전체', code: '7%' }], fallbackBasic)).toBe(fallbackBasic)
    expect(
      resolveDeptList(
        [
          { name: '전체', code: '3%' },
          { name: '', code: '305' },
          { name: '빈코드', code: '   ' },
        ],
        fallbackLiberal,
      ),
    ).toBe(fallbackLiberal)
  })
})

describe('resolveAreaDeptList (영역별 독립 판정)', () => {
  it('전공·교양·기초 중 유효한 영역만 서버 목록을 쓰고 나머지는 내장 목록을 쓴다', () => {
    const serverData = {
      major: [],
      liberal: [{ name: '전체', code: '3%' }],
      basic: [
        { name: '전체', code: '7%' },
        { name: '서버기초', code: '799' },
      ],
    }

    expect(resolveAreaDeptList(serverData, '전공', fallbackMajor)).toBe(fallbackMajor)
    expect(resolveAreaDeptList(serverData, '교양', fallbackLiberal)).toBe(fallbackLiberal)
    expect(resolveAreaDeptList(serverData, '기초', fallbackBasic)).toEqual([
      { name: '전체', code: '7%' },
      { name: '서버기초', code: '799' },
    ])
  })

  it('서버 응답 전체가 객체가 아닌 이상한 형식이면 내장 목록을 반환한다', () => {
    expect(resolveAreaDeptList(null, '전공', fallbackMajor)).toBe(fallbackMajor)
    expect(resolveAreaDeptList('<html>502</html>', '전공', fallbackMajor)).toBe(fallbackMajor)
    expect(resolveAreaDeptList([], '교양', fallbackLiberal)).toBe(fallbackLiberal)
  })
})

describe('fetchTimeTableDepts', () => {
  it('파라미터는 year, semester, campus 셋만 고정 순서로 보낸다', async () => {
    axios.get.mockResolvedValueOnce({ data: { major: [], liberal: [], basic: [] } })

    await fetchTimeTableDepts({ year: '2027', semester: '1', campus: 'H1' })

    expect(axios.get).toHaveBeenCalledWith(
      'https://hufs-clock-api.vercel.app/api/timetable/depts?year=2027&semester=1&campus=H1',
    )
  })
})
