import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import App from '../../App'
import useSettingStore from '../../store/useSettingStore'
import { CAMPUS_DATA } from '../../constants/campusConfig'
import { cropToRect } from '../../utils/bgCrop'
import { BgImageError } from '../../utils/bgImage'
import { BgPhotoStoreError } from '../../utils/bgPhotoStore'

const mockTrack = vi.fn()
const mockSwalFire = vi.fn()
const mockListPhotos = vi.fn()
const mockGetDisplay = vi.fn()
const mockGetSource = vi.fn()
const mockAddPhoto = vi.fn()
const mockUpdateCrop = vi.fn()
const mockDeletePhoto = vi.fn()
const mockValidateFile = vi.fn()
const mockDecodeFile = vi.fn()
const mockRenderCrop = vi.fn()
const mockRenderSource = vi.fn()

vi.mock('../../api/track', () => ({
  default: (...args) => mockTrack(...args),
}))

vi.mock('sweetalert2', () => ({
  default: {
    fire: (...args) => mockSwalFire(...args),
  },
}))

vi.mock('../../utils/bgPhotoStore', async () => {
  const actual = await vi.importActual('../../utils/bgPhotoStore')
  return {
    ...actual,
    listPhotos: (...args) => mockListPhotos(...args),
    getDisplay: (...args) => mockGetDisplay(...args),
    getSource: (...args) => mockGetSource(...args),
    addPhoto: (...args) => mockAddPhoto(...args),
    updateCrop: (...args) => mockUpdateCrop(...args),
    deletePhoto: (...args) => mockDeletePhoto(...args),
  }
})

vi.mock('../../utils/bgImage', async () => {
  const actual = await vi.importActual('../../utils/bgImage')
  return {
    ...actual,
    validateFile: (...args) => mockValidateFile(...args),
    decodeFile: (...args) => mockDecodeFile(...args),
    renderCrop: (...args) => mockRenderCrop(...args),
    renderSource: (...args) => mockRenderSource(...args),
  }
})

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
      enable: vi.fn(),
      disable: vi.fn(),
    },
  }),
}))

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let urlCounter = 0
let revokedUrls = []

beforeEach(() => {
  urlCounter = 0
  revokedUrls = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-${++urlCounter}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revokedUrls.push(url)
  })

  mockTrack.mockReset()
  mockSwalFire.mockReset().mockResolvedValue({ isConfirmed: false })
  mockListPhotos.mockReset().mockResolvedValue([])
  mockGetDisplay.mockReset().mockResolvedValue(null)
  mockGetSource.mockReset().mockResolvedValue(null)
  mockAddPhoto.mockReset()
  mockUpdateCrop.mockReset()
  mockDeletePhoto.mockReset().mockResolvedValue(undefined)
  mockValidateFile.mockReset().mockResolvedValue({ ok: true })
  mockDecodeFile.mockReset().mockImplementation(async () => ({
    width: 1920,
    height: 1080,
    close: vi.fn(),
  }))
  mockRenderCrop.mockReset().mockResolvedValue(new Blob(['display'], { type: 'image/webp' }))
  mockRenderSource.mockReset().mockResolvedValue(new Blob(['source'], { type: 'image/webp' }))

  useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: {}, hasHydrated: true })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function openModalAndWaitList() {
  fireEvent.click(screen.getByRole('button', { name: '배경변경' }))
  await screen.findByRole('dialog', { name: '배경 선택' })
  await waitFor(() => {
    const addBtn = screen.queryByRole('button', { name: '사진 올리기' })
    const fullBox = document.querySelector('.bg-tile-full')
    expect(Boolean(fullBox) || (addBtn && !addBtn.disabled)).toBe(true)
  })
}

function makeFakeFile(name = 'sample.jpg') {
  return new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type: 'image/jpeg' })
}

describe('내 사진 업로드·맞추기·적용·삭제 흐름 (U1~U11)', () => {
  it('U1. 목록에서 +를 눌러 정상 사진을 저장하면 안내→맞추기→목록으로 이동하고 배경 적용 및 bg_change 1회 전송', async () => {
    // Given: 빈 내 사진 목록, 저장 시 DB에 1장이 추가되도록 구성
    const dbPhotos = []
    const dbDisplays = new Map()
    mockListPhotos.mockImplementation(async () => [...dbPhotos])
    mockGetDisplay.mockImplementation(async (id) => dbDisplays.get(id) ?? null)
    mockAddPhoto.mockImplementation(async ({ display, crop }) => {
      const meta = { id: 'photo-new-1', crop, createdAt: 100 }
      dbPhotos.push(meta)
      dbDisplays.set(meta.id, display)
      return meta
    })

    const { container } = render(<App />)
    mockTrack.mockClear()

    // When: 모달 열기 -> + -> 정상 파일 선택 -> 저장
    await openModalAndWaitList()
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    expect(screen.getByRole('dialog', { name: '사진 올리기' })).toBeInTheDocument()

    const fileInput = container.querySelector('input[type="file"]')
    fireEvent.change(fileInput, { target: { files: [makeFakeFile('trip.jpg')] } })

    await screen.findByRole('dialog', { name: '사진 맞추기' })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))

    // Then: 목록으로 돌아오고, 내 사진 1이 생기며 현재 캠퍼스 배경이 되고 bg_change가 매개변수 없이 1회 호출된다
    await screen.findByRole('dialog', { name: '배경 선택' })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '내 사진 1' })).toHaveAttribute('aria-pressed', 'true')
    })
    expect(useSettingStore.getState().bgByCampus.SEOUL).toBe('my:photo-new-1')
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith('bg_change')
    expect(container.querySelector('.main-background-image-container').style.backgroundImage).toContain('blob:test-')
  })

  it('U2. 안내에서 HEIC·글 파일·21MB·깨진 사진은 각각 맞는 토스트가 뜨고, 취소는 토스트 없이 안내에 남는다', async () => {
    const { container } = render(<App />)
    await openModalAndWaitList()
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    expect(screen.getByRole('dialog', { name: '사진 올리기' })).toBeInTheDocument()

    const fileInput = container.querySelector('input[type="file"]')

    // 1. HEIC
    mockValidateFile.mockResolvedValueOnce({ ok: false, reason: 'heic' })
    fireEvent.change(fileInput, { target: { files: [makeFakeFile('a.heic')] } })
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(1))
    expect(mockSwalFire.mock.calls[0][0].title).toBe('JPG, PNG, WebP 사진만 올릴 수 있어요.')
    expect(screen.getByRole('dialog', { name: '사진 올리기' })).toBeInTheDocument()

    // 2. 확장자만 jpg인 글 파일
    mockValidateFile.mockResolvedValueOnce({ ok: false, reason: 'type' })
    fireEvent.change(fileInput, { target: { files: [makeFakeFile('text.jpg')] } })
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(2))
    expect(mockSwalFire.mock.calls[1][0].title).toBe('JPG, PNG, WebP 사진만 올릴 수 있어요.')

    // 3. 21MB 초과
    mockValidateFile.mockResolvedValueOnce({ ok: false, reason: 'size' })
    fireEvent.change(fileInput, { target: { files: [makeFakeFile('big.jpg')] } })
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(3))
    expect(mockSwalFire.mock.calls[2][0].title).toBe('20MB 이하 사진만 올릴 수 있어요.')

    // 4. 깨진 사진 (decodeFile 실패)
    mockValidateFile.mockResolvedValueOnce({ ok: true })
    mockDecodeFile.mockRejectedValueOnce(new BgImageError('decode', 'failed'))
    fireEvent.change(fileInput, { target: { files: [makeFakeFile('broken.jpg')] } })
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(4))
    expect(mockSwalFire.mock.calls[3][0].title).toBe('사진을 열 수 없어요.')

    // 5. 파일 선택 취소 (빈 files)
    fireEvent.change(fileInput, { target: { files: [] } })
    expect(mockSwalFire).toHaveBeenCalledTimes(4)
    expect(screen.getByRole('dialog', { name: '사진 올리기' })).toBeInTheDocument()
  })

  it('U3. 맞추기에서 끌기·휠·막대를 써도 틀에 빈 곳이 없고 저장된 crop이 틀 안과 일치한다', async () => {
    // Given: 2400x1600 사진으로 맞추기 진입
    mockDecodeFile.mockResolvedValueOnce({ width: 2400, height: 1600, close: vi.fn() })
    let savedCrop = null
    mockAddPhoto.mockImplementation(async ({ crop }) => {
      savedCrop = crop
      return { id: 'cropped-1', crop, createdAt: 1 }
    })

    const { container } = render(<App />)
    await openModalAndWaitList()
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [makeFakeFile()] },
    })

    await screen.findByRole('dialog', { name: '사진 맞추기' })
    const view = container.querySelector('.bg-crop-view')
    const slider = screen.getByRole('slider', { name: '사진 크기' })

    // When: 막대 확대 -> 휠 확대 -> 끝까지 끌기
    fireEvent.change(slider, { target: { value: '2' } })
    expect(Number(slider.value)).toBeCloseTo(2, 2)

    const wheelEvt = new WheelEvent('wheel', { deltaY: -200, clientX: 300, clientY: 150, bubbles: true, cancelable: true })
    act(() => {
      view.dispatchEvent(wheelEvt)
    })
    expect(wheelEvt.defaultPrevented).toBe(true)
    expect(Number(slider.value)).toBeGreaterThan(2)

    fireEvent.pointerDown(view, { pointerId: 1, button: 0, clientX: 200, clientY: 150 })
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 1200, clientY: 950 })
    fireEvent.pointerUp(view, { pointerId: 1 })

    // Then: 사진이 흰 틀을 빈틈없이 덮고, 저장 시 renderCrop과 addPhoto에 같은 crop이 전달된다
    const photo = container.querySelector('.bg-crop-photo')
    const frame = container.querySelector('.bg-crop-frame')
    const photoLeft = parseFloat(photo.style.left)
    const photoTop = parseFloat(photo.style.top)
    const photoW = parseFloat(photo.style.width)
    const photoH = parseFloat(photo.style.height)
    const frameLeft = parseFloat(frame.style.left)
    const frameTop = parseFloat(frame.style.top)
    const frameW = parseFloat(frame.style.width)
    const frameH = parseFloat(frame.style.height)

    expect(photoLeft).toBeLessThanOrEqual(frameLeft + 0.01)
    expect(photoTop).toBeLessThanOrEqual(frameTop + 0.01)
    expect(photoLeft + photoW).toBeGreaterThanOrEqual(frameLeft + frameW - 0.01)
    expect(photoTop + photoH).toBeGreaterThanOrEqual(frameTop + frameH - 0.01)

    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByRole('dialog', { name: '배경 선택' })

    expect(savedCrop).not.toBeNull()
    expect(mockRenderCrop).toHaveBeenCalledWith(expect.anything(), savedCrop)
    const rect = cropToRect(savedCrop, 2400, 1600)
    const scale = frameW / rect.sw
    expect(frameLeft - rect.sx * scale).toBeCloseTo(photoLeft, 2)
    expect(frameTop - rect.sy * scale).toBeCloseTo(photoTop, 2)
  })

  it('U4. 맞추기에서 취소·×·Esc를 누르면 저장 없이 목록으로 돌아가고 배경은 그대로다', async () => {
    const closeSpies = []
    mockDecodeFile.mockImplementation(async () => {
      const close = vi.fn()
      closeSpies.push(close)
      return { width: 1920, height: 1080, close }
    })

    const { container } = render(<App />)
    await openModalAndWaitList()

    const enterCrop = async () => {
      fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
      fireEvent.change(container.querySelector('input[type="file"]'), {
        target: { files: [makeFakeFile()] },
      })
      await screen.findByRole('dialog', { name: '사진 맞추기' })
    }

    // 1. 취소 버튼
    await enterCrop()
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    // 2. X 버튼
    await enterCrop()
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    // 3. Esc 키
    await enterCrop()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    expect(mockAddPhoto).not.toHaveBeenCalled()
    expect(useSettingStore.getState().bgByCampus).toEqual({})
    expect(closeSpies).toHaveLength(3)
    closeSpies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1))
  })

  it('U5. 저장 중 중복 클릭·나가기가 막히고 1장만 저장되며, limit·quota 실패면 맞추기에 남고 토스트가 뜬다', async () => {
    const deferred = createDeferred()
    mockAddPhoto.mockReturnValueOnce(deferred.promise)

    const { container } = render(<App />)
    await openModalAndWaitList()
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [makeFakeFile()] },
    })
    await screen.findByRole('dialog', { name: '사진 맞추기' })

    // When: 저장 클릭 직후 중복 클릭 및 취소·X·Esc 시도
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    const savingBtn = await screen.findByRole('button', { name: '저장 중' })
    expect(savingBtn).toBeDisabled()
    expect(screen.getByRole('button', { name: '취소' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '닫기' })).toBeDisabled()

    fireEvent.click(savingBtn)
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '사진 맞추기' })).toBeInTheDocument()

    // limit 실패 시 맞추기에 머물고 토스트 표시
    deferred.reject(new BgPhotoStoreError('limit', 'limit'))
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(1))
    expect(mockSwalFire.mock.calls[0][0].title).toBe('내 사진은 5장까지 올릴 수 있어요.')
    expect(screen.getByRole('dialog', { name: '사진 맞추기' })).toBeInTheDocument()
    expect(mockAddPhoto).toHaveBeenCalledTimes(1)

    // quota 실패 시 맞추기에 머물고 토스트 표시
    mockAddPhoto.mockRejectedValueOnce(new BgPhotoStoreError('quota', 'quota'))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(2))
    expect(mockSwalFire.mock.calls[1][0].title).toBe('저장 공간이 부족해요.')
    expect(screen.getByRole('dialog', { name: '사진 맞추기' })).toBeInTheDocument()

    // 저장 중 배경변경 버튼으로 모달을 닫으면 저장은 완료하되 배경은 바꾸지 않는다
    const deferredBgClose = createDeferred()
    mockAddPhoto.mockReturnValueOnce(deferredBgClose.promise)
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByRole('button', { name: '저장 중' })
    fireEvent.click(screen.getByRole('button', { name: '배경변경' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => {
      deferredBgClose.resolve({ id: 'saved-after-close', crop: { cx: 0.5, cy: 0.5, zoom: 1, aspect: 1.6 }, createdAt: 2 })
    })
    expect(useSettingStore.getState().bgByCampus.SEOUL).toBeUndefined()
  })

  it('U6. 배경으로 쓰는 내 사진의 위치를 다시 맞춰 저장하면 장수는 그대로이고 배경과 미리보기가 바로 바뀐다', async () => {
    // Given: 서울 배경으로 사용 중인 내 사진 1장
    let currentDisplayBlob = new Blob(['v1'], { type: 'image/webp' })
    let currentMeta = { id: 'my-1', crop: { cx: 0.5, cy: 0.5, zoom: 1, aspect: 16 / 9 }, createdAt: 10 }
    mockListPhotos.mockImplementation(async () => [currentMeta])
    mockGetDisplay.mockImplementation(async (id) => (id === 'my-1' ? currentDisplayBlob : null))
    mockGetSource.mockResolvedValue(new Blob(['src-1'], { type: 'image/webp' }))
    mockRenderCrop.mockResolvedValueOnce(new Blob(['v2'], { type: 'image/webp' }))
    mockUpdateCrop.mockImplementation(async (id, { display, crop }) => {
      currentDisplayBlob = display
      currentMeta = { ...currentMeta, crop }
      return currentMeta
    })

    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 'my:my-1' } })
    const { container } = render(<App />)
    await waitFor(() => {
      expect(container.querySelector('.main-background-image-container').style.backgroundImage).toContain('blob:test-')
    })
    const initialBgUrl = container.querySelector('.main-background-image-container').style.backgroundImage

    // When: 모달 열기 -> 위치 맞추기 -> 확대 -> 저장
    await openModalAndWaitList()
    const initialThumbUrl = screen.getByRole('button', { name: '내 사진 1' }).style.backgroundImage

    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 위치 맞추기' }))
    await screen.findByRole('dialog', { name: '사진 맞추기' })
    fireEvent.change(screen.getByRole('slider', { name: '사진 크기' }), { target: { value: '2.5' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))

    // Then: addPhoto는 호출되지 않고 updateCrop만 호출되며 배경과 목록 썸네일이 즉시 새 URL로 바뀐다
    await screen.findByRole('dialog', { name: '배경 선택' })
    expect(mockAddPhoto).not.toHaveBeenCalled()
    expect(mockUpdateCrop).toHaveBeenCalledTimes(1)
    expect(mockUpdateCrop).toHaveBeenCalledWith('my-1', expect.objectContaining({ crop: expect.objectContaining({ zoom: 2.5 }) }))

    await waitFor(() => {
      const nextBgUrl = container.querySelector('.main-background-image-container').style.backgroundImage
      const nextThumbUrl = screen.getByRole('button', { name: '내 사진 1' }).style.backgroundImage
      expect(nextBgUrl).not.toBe(initialBgUrl)
      expect(nextThumbUrl).not.toBe(initialThumbUrl)
    })
    expect(container.querySelectorAll('.bg-tile-delete')).toHaveLength(1)
  })

  it('U7. 삭제 버튼은 Swal 확인 창을 띄우고, 취소·Esc면 유지되며 삭제 확인 시 쓰던 모든 캠퍼스가 첫 기본 사진이 된다', async () => {
    // Given: 서울과 글로벌이 같은 내 사진('my-1')을 쓰고 있다
    let photos = [{ id: 'my-1', crop: { cx: 0.5, cy: 0.5, zoom: 1, aspect: 1.6 }, createdAt: 10 }]
    mockListPhotos.mockImplementation(async () => [...photos])
    mockGetDisplay.mockImplementation(async (id) => (photos.some((p) => p.id === id) ? new Blob(['d'], { type: 'image/webp' }) : null))
    mockDeletePhoto.mockImplementation(async (id) => {
      photos = photos.filter((p) => p.id !== id)
    })

    useSettingStore.setState({
      selectedCampus: 'SEOUL',
      bgIndex: 2,
      bgByCampus: { SEOUL: 'my:my-1', GLOBAL: 'my:my-1' },
    })
    render(<App />)
    await openModalAndWaitList()

    // 1. 확인 창이 열린 동안 Esc를 눌러도 배경 모달은 닫히지 않고, 취소 시 그대로 유지
    const confirmDeferred = createDeferred()
    mockSwalFire.mockReturnValueOnce(confirmDeferred.promise)

    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))
    expect(mockSwalFire).toHaveBeenCalledTimes(1)
    expect(mockSwalFire.mock.calls[0][0]).toMatchObject({
      title: '사진을 삭제할까요?',
      text: '지금 쓰는 배경이에요.\n삭제하면 기본 사진으로 바뀌어요.',
      confirmButtonText: '삭제',
      cancelButtonText: '취소',
      customClass: expect.objectContaining({
        popup: 'winter-popup',
        htmlContainer: 'winter-content bg-confirm-content',
      }),
    })

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    await act(async () => {
      confirmDeferred.resolve({ isConfirmed: false })
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(mockDeletePhoto).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    // 2. 삭제 실패 시 사진과 선택값 유지 + 토스트
    mockSwalFire.mockResolvedValueOnce({ isConfirmed: true })
    mockDeletePhoto.mockRejectedValueOnce(new Error('fail'))
    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))
    await waitFor(() => expect(mockSwalFire).toHaveBeenCalledTimes(3))
    expect(mockSwalFire.mock.calls[2][0].title).toBe('사진을 삭제하지 못했어요.')
    expect(useSettingStore.getState().bgByCampus).toEqual({ SEOUL: 'my:my-1', GLOBAL: 'my:my-1' })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })

    // 3. 삭제 확인 성공 -> 지워지고 쓰던 캠퍼스 모두 0이 되며 모달은 열린 채로 유지
    mockSwalFire.mockResolvedValueOnce({ isConfirmed: true })
    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))
    await waitFor(() => expect(useSettingStore.getState().bgByCampus).toEqual({ SEOUL: 0, GLOBAL: 0 }))
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: '내 사진 1' })).toBeNull())
  })

  it('U8. 내 사진이 배경일 때 첫 기본 사진을 누르면 기본 사진으로 바뀌고 bg_change가 1번 간다', async () => {
    mockListPhotos.mockResolvedValue([{ id: 'my-1', crop: null, createdAt: 1 }])
    mockGetDisplay.mockResolvedValue(new Blob(['d'], { type: 'image/webp' }))
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 'my:my-1' } })

    const { container } = render(<App />)
    await waitFor(() => {
      expect(container.querySelector('.main-background-image-container').style.backgroundImage).toContain('blob:test-')
    })
    mockTrack.mockClear()

    await openModalAndWaitList()
    // 내 사진 사용 중에는 기본 사진 1에 체크가 없어야 한다
    expect(screen.getByRole('button', { name: '기본 사진 1' })).toHaveAttribute('aria-pressed', 'false')

    // When: 첫 기본 사진(index 0) 클릭
    fireEvent.click(screen.getByRole('button', { name: '기본 사진 1' }))

    // Then: 기본 사진 0으로 바뀌고 bg_change 1회 전송
    expect(useSettingStore.getState().bgByCampus.SEOUL).toBe(0)
    expect(container.querySelector('.main-background-image-container').style.backgroundImage).toContain(
      CAMPUS_DATA.SEOUL.background[0]
    )
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith('bg_change')
  })

  it('U9. 서울은 내 사진, 글로벌은 기본 사진일 때 캠퍼스를 바꾸면 각자 기억한 배경이 나온다', async () => {
    mockGetDisplay.mockImplementation(async (id) => (id === 'seoul-my' ? new Blob(['seoul'], { type: 'image/webp' }) : null))
    useSettingStore.setState({
      selectedCampus: 'SEOUL',
      bgIndex: 0,
      bgByCampus: { SEOUL: 'my:seoul-my', GLOBAL: 3 },
    })

    const { container } = render(<App />)
    const bgEl = () => container.querySelector('.main-background-image-container')

    await waitFor(() => expect(bgEl().style.backgroundImage).toContain('blob:test-'))

    // When: 글로벌로 전환
    act(() => {
      useSettingStore.getState().setCampus('GLOBAL')
    })
    expect(bgEl().style.backgroundImage).toContain(CAMPUS_DATA.GLOBAL.background[3])

    // When: 다시 서울로 복귀
    act(() => {
      useSettingStore.getState().setCampus('SEOUL')
    })
    await waitFor(() => expect(bgEl().style.backgroundImage).toContain('blob:test-'))
  })

  it('U10. 새 탭은 display 하나만 읽고 로딩 중 기본 사진이 보이지 않으며, 사라지거나 DB 차단 시 첫 기본 사진으로 대체된다', async () => {
    // 1. display 로딩 중에는 기본 사진을 보이지 않고, 완료 시 표시
    const displayDeferred = createDeferred()
    mockGetDisplay.mockReturnValueOnce(displayDeferred.promise)
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 2, bgByCampus: { SEOUL: 'my:saved-1' } })

    const { container, unmount } = render(<App />)
    const bgEl = container.querySelector('.main-background-image-container')
    expect(bgEl).toHaveClass('is-loading')
    expect(bgEl.style.backgroundImage).toBe('')
    expect(mockGetDisplay).toHaveBeenCalledTimes(1)
    expect(mockGetDisplay).toHaveBeenCalledWith('saved-1')
    expect(mockListPhotos).not.toHaveBeenCalled()
    expect(mockGetSource).not.toHaveBeenCalled()

    await act(async () => {
      displayDeferred.resolve(new Blob(['img'], { type: 'image/webp' }))
    })
    expect(bgEl).not.toHaveClass('is-loading')
    expect(bgEl.style.backgroundImage).toContain('blob:test-')
    unmount()

    // 2. 다른 탭에서 지워져 display가 null이면 첫 기본 사진(index 0, 기존 bgIndex 2가 아님)으로 대체
    mockGetDisplay.mockResolvedValueOnce(null)
    const { container: c2, unmount: u2 } = render(<App />)
    await waitFor(() => {
      expect(c2.querySelector('.main-background-image-container').style.backgroundImage).toContain(
        CAMPUS_DATA.SEOUL.background[0]
      )
    })
    u2()

    // 3. DB가 막혔으면 첫 기본 사진으로 대체되고, 모달에서 + 누르면 안내 토스트가 뜬다
    mockGetDisplay.mockRejectedValueOnce(new BgPhotoStoreError('unavailable', 'blocked'))
    mockListPhotos.mockRejectedValueOnce(new BgPhotoStoreError('unavailable', 'blocked'))
    const { container: c3 } = render(<App />)
    await waitFor(() => {
      expect(c3.querySelector('.main-background-image-container').style.backgroundImage).toContain(
        CAMPUS_DATA.SEOUL.background[0]
      )
    })
    await openModalAndWaitList()
    fireEvent.click(screen.getByRole('button', { name: '사진 올리기' }))
    expect(mockSwalFire).toHaveBeenCalledWith(
      expect.objectContaining({ title: '이 브라우저에서는 사진을 저장할 수 없어요.' })
    )
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()
  })

  it('U11. 5장이면 + 칸 대신 안내가 나오고, 1장 지우면 + 칸이 돌아온다', async () => {
    // Given: 내 사진 5장
    let photos = Array.from({ length: 5 }, (_, i) => ({
      id: `p-${i + 1}`,
      crop: null,
      createdAt: i + 1,
    }))
    mockListPhotos.mockImplementation(async () => [...photos])
    mockGetDisplay.mockImplementation(async (id) => (photos.some((p) => p.id === id) ? new Blob(['x'], { type: 'image/webp' }) : null))
    mockDeletePhoto.mockImplementation(async (id) => {
      photos = photos.filter((p) => p.id !== id)
    })

    const { container } = render(<App />)
    await openModalAndWaitList()

    // Then: + 버튼이 없고 .bg-tile-full 안내가 표시된다
    expect(screen.queryByRole('button', { name: '사진 올리기' })).toBeNull()
    const fullBox = container.querySelector('.bg-tile-full')
    expect(fullBox).not.toBeNull()
    expect(fullBox.textContent).toContain('내 사진은')
    expect(fullBox.textContent).toContain('5장까지 올릴 수 있어요')

    // When: 1장 삭제
    mockSwalFire.mockResolvedValueOnce({ isConfirmed: true })
    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))

    // Then: + 버튼이 돌아온다
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '사진 올리기' })).toBeInTheDocument()
    })
    expect(container.querySelector('.bg-tile-full')).toBeNull()
    expect(revokedUrls.length).toBeGreaterThan(0)
  })

  it('V1. 기본 사진 또는 내 사진 A에서 내 사진 B로 바꿀 때 읽는 동안 이전 배경이 남고, B 준비 후 A의 URL이 해제된다', async () => {
    // 1. 기본 사진 -> 내 사진 B (읽기가 늦는 동안 기본 사진 유지)
    const deferredB1 = createDeferred()
    mockGetDisplay.mockImplementation((id) => (id === 'photo-b' ? deferredB1.promise : Promise.resolve(null)))
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 1 }, hasHydrated: true })

    const { container, unmount } = render(<App />)
    const bgEl = () => container.querySelector('.main-background-image-container')
    // 기본 사진 효과가 lastBg를 기록하도록 마이크로태스크 대기
    await act(async () => {
      await Promise.resolve()
    })
    expect(bgEl().style.backgroundImage).toContain(CAMPUS_DATA.SEOUL.background[1])

    act(() => {
      useSettingStore.getState().setBgPhoto('photo-b')
    })
    // 읽는 동안 빈 화면(is-loading)이 아니라 이전 기본 사진이 남아 있다
    expect(bgEl()).not.toHaveClass('is-loading')
    expect(bgEl().style.backgroundImage).toContain(CAMPUS_DATA.SEOUL.background[1])

    await act(async () => {
      deferredB1.resolve(new Blob(['b'], { type: 'image/webp' }))
    })
    expect(bgEl().style.backgroundImage).toContain('blob:test-')
    unmount()

    // 2. 내 사진 A -> 내 사진 B (getDisplay + img.decode가 끝날 때까지 A와 A의 URL 유지, 교체 후 해제)
    const decodeDeferred = createDeferred()
    const decodeMock = vi
      .fn()
      .mockResolvedValueOnce(undefined) // A decode 즉시 완료
      .mockReturnValueOnce(decodeDeferred.promise) // B decode 지연
    vi.stubGlobal(
      'Image',
      class FakeImage {
        decode() {
          return decodeMock()
        }
      }
    )

    const deferredB2 = createDeferred()
    mockGetDisplay.mockImplementation((id) => {
      if (id === 'photo-a') return Promise.resolve(new Blob(['a'], { type: 'image/webp' }))
      if (id === 'photo-b') return deferredB2.promise
      return Promise.resolve(null)
    })
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 'my:photo-a' }, hasHydrated: true })

    const { container: c2, unmount: u2 } = render(<App />)
    const bgEl2 = () => c2.querySelector('.main-background-image-container')
    await waitFor(() => expect(bgEl2().style.backgroundImage).toContain('blob:test-'))
    const urlA = bgEl2().style.backgroundImage.match(/blob:test-\d+/)[0]
    revokedUrls = []

    // When: 내 사진 B 선택 (getDisplay 지연)
    act(() => {
      useSettingStore.getState().setBgPhoto('photo-b')
    })
    expect(bgEl2()).not.toHaveClass('is-loading')
    expect(bgEl2().style.backgroundImage).toContain(urlA)
    expect(revokedUrls).not.toContain(urlA)

    // getDisplay는 끝났지만 img.decode가 아직 진행 중이면 여전히 A 유지, A URL 미해제
    await act(async () => {
      deferredB2.resolve(new Blob(['b'], { type: 'image/webp' }))
    })
    expect(bgEl2().style.backgroundImage).toContain(urlA)
    expect(revokedUrls).not.toContain(urlA)

    // Then: img.decode 완료 후 B로 교체되고 그 뒤에 A의 URL이 해제된다
    await act(async () => {
      decodeDeferred.resolve()
    })
    expect(bgEl2().style.backgroundImage).not.toContain(urlA)
    expect(bgEl2().style.backgroundImage).toContain('blob:test-')
    expect(revokedUrls).toContain(urlA)
    u2()

    // 3. img.decode 실패 시 멈추지 않고 첫 기본 사진으로 대체된다
    vi.stubGlobal(
      'Image',
      class BrokenImage {
        decode() {
          return Promise.reject(new Error('corrupt'))
        }
      }
    )
    mockGetDisplay.mockResolvedValueOnce(new Blob(['bad'], { type: 'image/webp' }))
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 2, bgByCampus: { SEOUL: 'my:broken' }, hasHydrated: true })
    const { container: c3 } = render(<App />)
    await waitFor(() => {
      expect(c3.querySelector('.main-background-image-container').style.backgroundImage).toContain(
        CAMPUS_DATA.SEOUL.background[0]
      )
    })
    vi.unstubAllGlobals()
  })

  it('V2. 내 사진이 배경인 새 탭이 읽는 중이면 기본 사진이 보이지 않는다', async () => {
    // Given: 저장된 내 사진 배경과 지연되는 display 조회
    const deferred = createDeferred()
    mockGetDisplay.mockReturnValueOnce(deferred.promise)
    useSettingStore.setState({ selectedCampus: 'SEOUL', bgIndex: 0, bgByCampus: { SEOUL: 'my:first-load' }, hasHydrated: true })

    // When: 새 탭을 열어 읽는 중이다
    const { container } = render(<App />)
    const bgEl = container.querySelector('.main-background-image-container')

    // Then: 빈 상태(is-loading)이며 기본 사진이 보이지 않는다
    expect(bgEl).toHaveClass('is-loading')
    expect(bgEl.style.backgroundImage).toBe('')
    expect(bgEl.style.backgroundImage).not.toContain(CAMPUS_DATA.SEOUL.background[0])

    await act(async () => {
      deferred.resolve(new Blob(['ok'], { type: 'image/webp' }))
    })
    expect(bgEl).not.toHaveClass('is-loading')
    expect(bgEl.style.backgroundImage).toContain('blob:test-')
  })

  it('V3. 확인 창이 열려 있는 동안 App이 다시 그려져도 Esc로 확인 창만 닫히고 모달은 열린 채 남는다', async () => {
    // Given: 내 사진 1장이 있고 삭제 확인 창이 열려 있다
    mockListPhotos.mockResolvedValue([{ id: 'my-1', crop: null, createdAt: 1 }])
    mockGetDisplay.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
    const confirmDeferred = createDeferred()
    mockSwalFire.mockReturnValueOnce(confirmDeferred.promise)

    const { rerender } = render(<App />)
    await openModalAndWaitList()

    fireEvent.click(screen.getByRole('button', { name: '내 사진 1 삭제' }))
    expect(mockSwalFire).toHaveBeenCalledTimes(1)

    // Swal의 keydown 리스너가 먼저 등록된 상태를 흉내내고, 그 사이 App이 다시 그려져 모달 리스너가 재등록된다
    const swalEscHandler = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        confirmDeferred.resolve({ isConfirmed: false })
      }
    }
    window.addEventListener('keydown', swalEscHandler)

    // App 리렌더 유발 (스토어 상태 변경 + rerender)
    act(() => {
      useSettingStore.setState({ userName: '리렌더유저' })
    })
    rerender(<App />)

    // When: Esc 키를 누른다 (Swal 리스너가 먼저 promise를 풀어도 같은 이벤트의 모달 리스너는 무시해야 한다)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
      await Promise.resolve()
    })
    window.removeEventListener('keydown', swalEscHandler)

    // Then: 배경 모달은 여전히 열려 있다
    expect(screen.getByRole('dialog', { name: '배경 선택' })).toBeInTheDocument()

    // 다음 틱(setTimeout 0) 이후 다시 Esc를 누르면 모달이 정상적으로 닫힌다
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '배경 선택' })).toBeNull()
  })
})
