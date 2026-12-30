import { describe, it, expect } from 'vitest'
import { getDefaultTerm, getYearList } from './term'

describe('S1. getDefaultTerm', () => {
  it('1월에는 올해 1학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 0, 15))).toEqual({ year: 2026, semester: '1학기' })
  })

  it('6월 30일에는 올해 1학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 5, 30))).toEqual({ year: 2026, semester: '1학기' })
  })

  it('7월 1일에는 올해 2학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 6, 1))).toEqual({ year: 2026, semester: '2학기' })
  })

  it('11월 30일에는 올해 2학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 10, 30))).toEqual({ year: 2026, semester: '2학기' })
  })

  it('12월 1일에는 내년 1학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 11, 1))).toEqual({ year: 2027, semester: '1학기' })
  })

  it('12월 31일에는 내년 1학기를 반환한다', () => {
    expect(getDefaultTerm(new Date(2026, 11, 31))).toEqual({ year: 2027, semester: '1학기' })
  })
})

describe('S1. getYearList', () => {
  it('내년부터 과거 5년까지 7개 연도를 내림차순으로 반환한다', () => {
    expect(getYearList(new Date(2026, 5, 1))).toEqual([2027, 2026, 2025, 2024, 2023, 2022, 2021])
  })
})
