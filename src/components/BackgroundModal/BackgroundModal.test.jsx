import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import BackgroundModal from './BackgroundModal'
import App from '../../App'
import useSettingStore from '../../store/useSettingStore'
import { CAMPUS_DATA } from '../../constants/campusConfig'

const mockTrack = vi.fn()
const mockMousewheelEnable = vi.fn()
const mockMousewheelDisable = vi.fn()

vi.mock('../../api/track', () => ({
  default: (...args) => mockTrack(...args),
}))

vi.mock('../../pages/MainPage', () => ({
  default: () => <div data-testid="main-page" />,
}))

vi.mock('../../pages/SubPage1', () => ({
  default: () => <div data-testid="sub-page" />,
}))

vi.mock('../../pages/IntroSelect', () => ({
  default: () => <div data-testid="intro-select" />,
}))

vi.mock('swiper/react', () => ({
  Swiper: ({ children }) => <div data-testid="swiper">{children}</div>,
  SwiperSlide: ({ children }) => <div data-testid="swiper-slide">{children}</div>,
  useSwiper: () => ({
    mousewheel: {
      enable: mockMousewheelEnable,
      disable: mockMousewheelDisable,
    },
  }),
}))

describe('BackgroundModal', () => {
  beforeEach(() => {
    mockTrack.mockClear()
    mockMousewheelEnable.mockClear()
    mockMousewheelDisable.mockClear()
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: {} })
  })

  it('U1. 서울·글로벌 사진 수만큼 타일이 있고 현재 배경 하나에만 체크가 있으며 + 칸이 맨 뒤다', () => {
    for (const [campusKey, currentIndex] of [
      ['SEOUL', 2],
      ['GLOBAL', 4],
    ]) {
      const backgrounds = CAMPUS_DATA[campusKey].background
      const { container, unmount } = render(
        <BackgroundModal
          backgrounds={backgrounds}
          currentIndex={currentIndex}
          onSelect={vi.fn()}
          onClose={vi.fn()}
        />
      )

      const dialog = screen.getByRole('dialog', { name: '배경 선택' })
      const list = dialog.querySelector('.bg-modal-list')
      const tiles = list.querySelectorAll('.bg-tile')

      expect(tiles).toHaveLength(backgrounds.length)
      expect(list.querySelectorAll('.bg-tile-check')).toHaveLength(1)
      expect(list.querySelectorAll('.bg-tile.selected')).toHaveLength(1)
      expect(tiles[currentIndex]).toHaveClass('selected')
      expect(tiles[currentIndex].querySelector('.bg-tile-check')).not.toBeNull()

      backgrounds.forEach((_, idx) => {
        const btn = screen.getByRole('button', { name: `기본 사진 ${idx + 1}` })
        expect(btn).toHaveAttribute('aria-pressed', String(idx === currentIndex))
      })

      const addButton = screen.getByRole('button', { name: '사진 올리기' })
      expect(addButton).toHaveClass('bg-tile-add')
      expect(list.lastElementChild).toBe(addButton)
      expect(container.querySelectorAll('.bg-tile-delete')).toHaveLength(0)

      unmount()
    }
  })

  it('U2. 내 사진 2장이 있으면 삭제 버튼은 내 사진 2개에만 있고 기본 사진에는 0개다', () => {
    const backgrounds = CAMPUS_DATA.SEOUL.background
    const myPhotos = ['blob:my-photo-1', 'blob:my-photo-2']
    const onSelect = vi.fn()
    const onClose = vi.fn()

    const { container } = render(
      <BackgroundModal
        backgrounds={backgrounds}
        currentIndex={0}
        myPhotos={myPhotos}
        onSelect={onSelect}
        onClose={onClose}
      />
    )

    const list = container.querySelector('.bg-modal-list')
    const tiles = Array.from(list.querySelectorAll('.bg-tile'))
    expect(tiles).toHaveLength(backgrounds.length + myPhotos.length)

    // 기본 사진 타일에는 삭제 버튼이 아예 없다
    const defaultTiles = tiles.slice(0, backgrounds.length)
    defaultTiles.forEach((tile) => {
      expect(tile.querySelector('.bg-tile-delete')).toBeNull()
    })

    // 내 사진 타일에만 삭제 버튼이 있다
    const myTiles = tiles.slice(backgrounds.length)
    expect(myTiles).toHaveLength(2)
    myTiles.forEach((tile, idx) => {
      const selectBtn = tile.querySelector('.bg-tile-select')
      const deleteBtn = tile.querySelector('.bg-tile-delete')
      expect(selectBtn).toHaveAttribute('aria-label', `내 사진 ${idx + 1}`)
      expect(selectBtn).toHaveAttribute('aria-pressed', 'false')
      expect(deleteBtn).not.toBeNull()
      expect(deleteBtn).toHaveAttribute('aria-label', `내 사진 ${idx + 1} 삭제`)
    })
    expect(container.querySelectorAll('.bg-tile-delete')).toHaveLength(2)

    // 순서: 기본 사진 → 내 사진 → + 칸
    expect(list.lastElementChild).toHaveClass('bg-tile-add')

    // UI만 범위: 내 사진·삭제·+ 칸에는 클릭 동작이 없다
    fireEvent.click(screen.getByRole('button', { name: '내 사진 1' }))
    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('U3. 열린 모달은 배경변경 버튼, X, Esc로 닫힌다', () => {
    render(<App />)

    const toggleBtn = screen.getByRole('button', { name: '배경변경' })
    expect(toggleBtn).toHaveAttribute('aria-haspopup', 'dialog')
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog', { name: '배경 선택' })).toBeNull()

    // 1. 배경변경 버튼으로 열고 다시 눌러 닫기
    fireEvent.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    fireEvent.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog', { name: '배경 선택' })).toBeNull()

    // 2. X 버튼으로 닫기
    fireEvent.click(toggleBtn)
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('dialog', { name: '배경 선택' })).toBeNull()
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')

    // 3. Esc 키로 닫기
    fireEvent.click(toggleBtn)
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '배경 선택' })).toBeNull()
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
  })

  it('U4. 다른 기본 사진을 누르면 bgByCampus·배경이 바뀌고 bg_change가 1번 가며 모달은 열려 있다. 같은 사진은 통계가 안 간다', () => {
    const { container } = render(<App />)
    mockTrack.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '배경변경' }))
    const bgContainer = container.querySelector('.main-background-image-container')
    expect(bgContainer.style.backgroundImage).toContain(CAMPUS_DATA.SEOUL.background[0])

    // 다른 기본 사진(3번째, index 2) 선택
    fireEvent.click(screen.getByRole('button', { name: '기본 사진 3' }))
    expect(useSettingStore.getState().bgByCampus.SEOUL).toBe(2)
    expect(useSettingStore.getState().bgIndex).toBe(0)
    expect(bgContainer.style.backgroundImage).toContain(CAMPUS_DATA.SEOUL.background[2])
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith('bg_change')
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '기본 사진 3' })).toHaveAttribute('aria-pressed', 'true')

    // 같은 사진 다시 클릭 → 통계 미전송, 모달 유지
    fireEvent.click(screen.getByRole('button', { name: '기본 사진 3' }))
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()
  })

  it('C4. 저장된 번호가 사진 수보다 크면 배경이 비지 않고 체크 표시와 실제 배경이 같은 사진이다', () => {
    // Given: 서울 사진 5장보다 큰 번호(99 -> 99 % 5 = 4, 5번째 사진)가 저장돼 있다
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 99 } })

    // When: 앱을 열고 배경 선택 모달을 연다
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '배경변경' }))

    // Then: 실제 배경이 비지 않고 체크된 타일과 같은 사진이다
    const bgContainer = container.querySelector('.main-background-image-container')
    const expectedSrc = CAMPUS_DATA.SEOUL.background[4]
    expect(bgContainer.style.backgroundImage).toContain(expectedSrc)

    const selectedTile = container.querySelector('.bg-tile.selected')
    expect(selectedTile).not.toBeNull()
    expect(selectedTile.querySelector('.bg-tile-check')).not.toBeNull()
    const selectedBtn = selectedTile.querySelector('.bg-tile-select')
    expect(selectedBtn).toHaveAttribute('aria-label', '기본 사진 5')
    expect(selectedBtn).toHaveAttribute('aria-pressed', 'true')
    expect(selectedBtn.style.backgroundImage).toBe(bgContainer.style.backgroundImage)
  })

  it('모달 언마운트 시 Swiper 휠을 다시 켜고 Esc 리스너를 해제한다', () => {
    const onClose = vi.fn()
    const { unmount } = render(
      <BackgroundModal
        backgrounds={CAMPUS_DATA.SEOUL.background}
        currentIndex={0}
        onSelect={vi.fn()}
        onClose={onClose}
      />
    )

    const dialog = screen.getByRole('dialog', { name: '배경 선택' })
    fireEvent.mouseEnter(dialog)
    expect(mockMousewheelDisable).toHaveBeenCalledTimes(1)

    unmount()
    expect(mockMousewheelEnable).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
})
