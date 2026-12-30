import { describe, it, expect } from 'vitest'
import { menuArray } from './MenuList'

describe('MenuList 글자 수 제한', () => {
  it('모든 메뉴 이름은 공백 포함 5글자 이하이고 제거된 13개 긴 이름은 포함되지 않는다', () => {
    // Given: 랜덤 메뉴 목록 전체를 불러온다
    const removedLongMenus = [
      '치아바타 샌드위치',
      '토마토달걀볶음',
      '바질페스토우동',
      '토마토 파스타',
      '뚝배기불고기',
      '오코노미야끼',
      '페퍼로니피자',
      '알리오올리오',
      '파전+막걸리',
      '크림 파스타',
      '로제 파스타',
      '브런치 세트',
      '편의점 정식',
    ]

    // When: 공백 포함 6글자 이상인 이름과 제거 대상 포함 여부를 검사한다
    const tooLong = menuArray.filter((name) => name.length >= 6)
    const remainingRemoved = removedLongMenus.filter((name) => menuArray.includes(name))

    // Then: 6글자 이상인 이름이 하나도 없고 목록 길이는 109개다
    expect(tooLong).toEqual([])
    expect(remainingRemoved).toEqual([])
    expect(menuArray).toHaveLength(109)
  })
})
