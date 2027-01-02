import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axios from 'axios'
import Swal from 'sweetalert2'
import App from '../App'
import useSettingStore from '../store/useSettingStore'
import track from '../api/track'

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}))

let mockSwalPopup = null

vi.mock('sweetalert2', () => ({
  default: {
    fire: vi.fn((options = {}) => {
      const popup = document.createElement('div')
      const popupClass = options.customClass?.popup ?? ''
      popup.className = Array.isArray(popupClass) ? popupClass.join(' ') : popupClass
      mockSwalPopup = popup
      return Promise.resolve({ isDismissed: true })
    }),
    isVisible: vi.fn(() => Boolean(mockSwalPopup)),
    getPopup: vi.fn(() => mockSwalPopup),
    close: vi.fn(() => {
      if (mockSwalPopup) {
        mockSwalPopup.classList.add('glass-toast-hide')
      }
    }),
  },
}))

vi.mock('../api/track', () => ({
  default: vi.fn(),
}))

// App 전체를 렌더링하되 공지 버튼과 무관한 위젯·Swiper는 가볍게 대체한다
vi.mock('swiper/react', () => ({
  Swiper: ({ children }) => <div>{children}</div>,
  SwiperSlide: ({ children }) => <div>{children}</div>,
}))
vi.mock('swiper/css', () => ({}))
vi.mock('swiper/css/pagination', () => ({}))
vi.mock('swiper/modules', () => ({ Mousewheel: {}, Pagination: {} }))
vi.mock('../pages/IntroSelect', () => ({ default: () => null }))
vi.mock('../pages/SubPage1', () => ({ default: () => null }))
vi.mock('../components/NoticeTables/NoticeTable', () => ({ default: () => null }))
vi.mock('../components/CurrentTime/CurrentTime', () => ({ default: () => null }))
vi.mock('../components/LeftTime/LeftTime', () => ({ default: () => null }))
vi.mock('../components/MealTable/MealTable', () => ({ default: () => null }))
vi.mock('../components/SettingPopUp/SettingPopUp', () => ({ default: () => null }))
vi.mock('../components/TodaySentence/TodaySentence', () => ({ default: () => null }))
vi.mock('../components/LinkButtons/LinkButtons', () => ({ default: () => null }))

const NOTICES_URL = 'https://hufs-clock-api.vercel.app/api/app-notices'
const sampleNotices = [{ id: 7, message: '새 공지입니다' }]

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

function renderNewTab(queryClient = createQueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
}

function getNoticeButton(container) {
  return container.querySelector('.show-notice-btn')
}

function getUnreadBadge(container) {
  return container.querySelector('.notice-unread-badge')
}

async function flushQueries() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

beforeAll(async () => {
  // 모듈 import 시 시작되는 초기 localStorage 복원이 테스트 도중 끼어들지 않도록 한 번 끝낸다
  await vi.waitFor(() => {
    expect(useSettingStore.getState().hasHydrated).toBe(true)
  })
})

beforeEach(() => {
  vi.clearAllMocks()
  mockSwalPopup = null
  localStorage.clear()
  useSettingStore.setState({
    selectedCampus: 'SEOUL',
    lastSeenNoticeId: null,
    hasHydrated: true,
  })
})

describe('N1. 새 공지가 온 학생', () => {
  it('새 탭을 열어도 공지가 저절로 뜨지 않고, 버튼에 빨간 원이 있으며, 읽음으로 저장되지 않는다', async () => {
    // Given: 5번 공지까지 읽은 상태에서 7번 새 공지가 내려오도록 준비한다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    // When: 새 탭을 연다
    const { container } = renderNewTab()

    // Then: 버튼에 빨간 원과 접근성 안내가 표시되고, 자동 팝업이나 자동 읽음 저장은 일어나지 않는다
    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })
    await flushQueries()

    expect(axios.get).toHaveBeenCalledWith(NOTICES_URL)
    expect(Swal.fire).not.toHaveBeenCalled()
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(5)
    expect(getNoticeButton(container)).toHaveAttribute('aria-label', '개발자 공지, 새 공지 있음')
  })
})

describe('N2. 새 공지를 읽는 학생', () => {
  it('버튼을 누르면 최신 공지가 뜨고, 원이 사라지고, 최신 id가 저장된다', async () => {
    // Given: 5번 공지까지 읽은 상태에서 7번 새 공지가 도착한 새 탭을 연다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()

    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })

    // When: 개발자 공지 버튼을 누른다
    fireEvent.click(getNoticeButton(container))

    // Then: 최신 공지 토스트가 뜨고, 배지가 사라지며, 최신 id와 통계 이벤트가 기록된다
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        toast: true,
        position: 'top',
        title: '📢 새 공지입니다',
        customClass: {
          popup: 'glass-toast app-notice-toast',
          title: 'glass-toast-title',
        },
      }),
    )
    expect(track).toHaveBeenCalledWith('dev_notice_open')
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(getNoticeButton(container)).not.toHaveAttribute('aria-label')
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(7)
  })
})

describe('N3. 이미 읽은 학생', () => {
  it('새 탭을 다시 열면 원이 없고, 버튼을 누르면 공지를 다시 볼 수 있다', async () => {
    // Given: 최신 공지(7번)를 이미 읽은 상태로 설정한다
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    // When: 새 탭을 다시 열고 버튼을 누른다
    const { container } = renderNewTab()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()

    // Then: 처음에는 원이 없고, 버튼을 누르면 최신 공지를 다시 볼 수 있다
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(getNoticeButton(container)).not.toHaveAttribute('aria-label')

    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 새 공지입니다',
      }),
    )
    expect(track).toHaveBeenCalledWith('dev_notice_open')
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(7)
  })

  it('저장된 id가 최신 공지 id보다 크면 버튼을 눌러도 더 작은 id로 되돌리지 않는다', async () => {
    // Given: 저장된 id가 10이고 서버에서 7번 공지가 내려오는 상황을 만든다
    useSettingStore.setState({ lastSeenNoticeId: 10, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()

    // When: 개발자 공지 버튼을 누른다
    fireEvent.click(getNoticeButton(container))

    // Then: 공지는 보여주되 lastSeenNoticeId는 10 그대로 유지된다
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 새 공지입니다',
      }),
    )
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(10)
  })
})

describe('N4. 읽은 뒤 더 새로운 공지가 온 학생', () => {
  it('새 탭을 열면 원이 다시 보인다', async () => {
    // Given: 7번 공지를 읽은 뒤 8번 새 공지가 올라온 상태를 준비한다
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({
      data: [
        { id: 8, message: '더 새로운 공지입니다' },
        { id: 7, message: '이전 공지입니다' },
      ],
    })

    // When: 새 탭을 연다
    const { container } = renderNewTab()

    // Then: 원이 다시 보이고 공지는 저절로 뜨지 않는다
    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })
    expect(Swal.fire).not.toHaveBeenCalled()
    expect(getNoticeButton(container)).toHaveAttribute('aria-label', '개발자 공지, 새 공지 있음')
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(7)
  })
})

describe('N5. 처음 설치한 학생', () => {
  it('lastSeenNoticeId가 null인 상태에서 새 탭을 열면 원이 보인다', async () => {
    // Given: 처음 설치해 lastSeenNoticeId가 null이고 복원이 끝난 상태로 설정한다
    useSettingStore.setState({ lastSeenNoticeId: null, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    // When: 새 탭을 연다
    const { container } = renderNewTab()

    // Then: 원이 보이고 공지는 저절로 뜨거나 읽음 처리되지 않는다
    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })
    expect(Swal.fire).not.toHaveBeenCalled()
    expect(useSettingStore.getState().lastSeenNoticeId).toBeNull()
  })
})

describe('N6. 설정을 아직 불러오는 중', () => {
  it('공지가 먼저 도착해도 복원 전에는 원이 안 보이고, 버튼을 눌러도 읽음이 저장되지 않으며, 복원 뒤에는 저장된 값에 맞게 보인다', async () => {
    // Given: 설정 복원이 아직 끝나지 않은 상태에서 7번 공지가 먼저 도착하도록 준비한다
    useSettingStore.setState({ lastSeenNoticeId: null, hasHydrated: false })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    // When: 새 탭을 열어 공지 응답을 받은 뒤 복원 완료 전에 버튼을 누른다
    const { container } = renderNewTab()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()

    // Then: 복원 전에는 원이 안 보이고, 버튼을 눌러도 공지만 보여주고 읽음은 저장하지 않는다
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(getNoticeButton(container)).not.toHaveAttribute('aria-label')

    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 새 공지입니다',
      }),
    )
    expect(useSettingStore.getState().lastSeenNoticeId).toBeNull()

    // When: 스토리지 복원이 끝나고 이전 읽음 기록(5번)이 들어온다
    act(() => {
      useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    })

    // Then: 저장된 값(5 < 7)에 맞게 빨간 원이 보인다
    expect(getUnreadBadge(container)).toBeInTheDocument()
    expect(getNoticeButton(container)).toHaveAttribute('aria-label', '개발자 공지, 새 공지 있음')
  })

  it('복원 뒤에 이미 읽은 id로 복원되면 원이 보이지 않는다', async () => {
    // Given: 복원 전 상태에서 7번 공지가 먼저 도착한다
    useSettingStore.setState({ lastSeenNoticeId: null, hasHydrated: false })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    const { container } = renderNewTab()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()
    expect(getUnreadBadge(container)).not.toBeInTheDocument()

    // When: 스토리지 복원이 끝나고 이미 읽은 id(7)가 복원된다
    act(() => {
      useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    })

    // Then: 이미 읽은 공지이므로 원이 보이지 않는다
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(getNoticeButton(container)).not.toHaveAttribute('aria-label')
  })
})

describe('N7. 공지가 없거나 불러오지 못했을 때', () => {
  it('공지 목록이 비어 있으면 원이 없고, 버튼을 누르면 안내 토스트만 뜨고 읽음이 저장되지 않는다', async () => {
    // Given: 5번 공지까지 읽은 상태에서 서버가 빈 공지 목록을 돌려주도록 설정한다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: [] })

    // When: 새 탭을 열고 개발자 공지 버튼을 누른다
    const { container } = renderNewTab()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()

    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    fireEvent.click(getNoticeButton(container))

    // Then: 안내 토스트만 뜨고 lastSeenNoticeId는 바뀌지 않는다
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 등록된 공지사항이 없습니다.',
      }),
    )
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(5)
  })

  it('공지를 불러오지 못하면 원이 없고, 버튼을 누르면 안내 토스트만 뜨고 읽음이 저장되지 않는다', async () => {
    // Given: 5번 공지까지 읽은 상태에서 공지 API 요청이 실패하도록 설정한다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockRejectedValueOnce(new Error('network error'))

    // When: 새 탭을 열고 개발자 공지 버튼을 누른다
    const { container } = renderNewTab()
    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1)
    })
    await flushQueries()

    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    fireEvent.click(getNoticeButton(container))

    // Then: 안내 토스트만 뜨고 lastSeenNoticeId는 바뀌지 않는다
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 등록된 공지사항이 없습니다.',
      }),
    )
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(5)
  })
})

describe('N8. 탭을 여러 개 연 학생', () => {
  it('다른 탭에서 읽어 스토어의 lastSeenNoticeId가 바뀌면 이 탭에서도 원이 사라진다', async () => {
    // Given: 두 개의 탭이 열려 있고 둘 다 7번 새 공지의 빨간 원이 보이는 상태를 만든다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValue({ data: sampleNotices })

    const tabA = renderNewTab()
    const tabB = renderNewTab()

    await waitFor(() => {
      expect(getUnreadBadge(tabA.container)).toBeInTheDocument()
      expect(getUnreadBadge(tabB.container)).toBeInTheDocument()
    })

    // When: 탭 A에서 버튼을 눌러 읽는다
    fireEvent.click(getNoticeButton(tabA.container))

    // Then: 탭 A는 물론 탭 B에서도 원과 새 공지 aria-label이 사라진다
    expect(getUnreadBadge(tabA.container)).not.toBeInTheDocument()
    expect(getUnreadBadge(tabB.container)).not.toBeInTheDocument()
    expect(getNoticeButton(tabB.container)).not.toHaveAttribute('aria-label')
    expect(screen.getAllByRole('button', { name: '개발자 공지' })).toHaveLength(2)
  })

  it('외부 동기화(rehydrate)로 스토어의 lastSeenNoticeId가 갱신되면 열려 있던 탭의 원이 사라진다', async () => {
    // Given: 7번 새 공지의 빨간 원이 보이는 탭을 열어 둔다
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })

    const { container } = renderNewTab()
    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })

    // When: 다른 탭에서 읽은 결과가 chrome.storage.onChanged를 통해 스토어에 반영된다
    act(() => {
      useSettingStore.setState({ lastSeenNoticeId: 7 })
    })

    // Then: 이 탭의 원도 즉시 사라진다
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(getNoticeButton(container)).not.toHaveAttribute('aria-label')
  })
})

describe('공지 버튼 토글 닫기 (N1~N5)', () => {
  const countDevNoticeTrack = () =>
    track.mock.calls.filter(([name]) => name === 'dev_notice_open').length

  it('N1·N2: 공지가 열려 있을 때 다시 누르면 닫히고 통계·읽음은 늘지 않으며, 한 번 더 누르면 다시 열린다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()

    await waitFor(() => {
      expect(getUnreadBadge(container)).toBeInTheDocument()
    })

    // 1) 열기: 토스트 표시, 배지 제거, 통계 1회
    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(Swal.close).not.toHaveBeenCalled()
    expect(countDevNoticeTrack()).toBe(1)
    expect(getUnreadBadge(container)).not.toBeInTheDocument()
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(7)

    // 2) 열린 상태에서 다시 누르기: 닫히고 통계는 늘지 않는다
    fireEvent.click(getNoticeButton(container))
    expect(Swal.close).toHaveBeenCalledTimes(1)
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(countDevNoticeTrack()).toBe(1)

    // 3) 닫힘 애니메이션이 끝난 뒤 다시 누르기: 새로 열리고 통계가 2회가 된다
    mockSwalPopup = null
    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledTimes(2)
    expect(countDevNoticeTrack()).toBe(2)
  })

  it('닫힘 애니메이션 중(glass-toast-hide)에 다시 누르면 새로 열린다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1))
    await flushQueries()

    // 열기 -> 닫기 시작 (mockSwalPopup에 glass-toast-hide 추가, DOM에는 아직 남아 isVisible() === true)
    fireEvent.click(getNoticeButton(container))
    fireEvent.click(getNoticeButton(container))
    expect(Swal.close).toHaveBeenCalledTimes(1)
    expect(Swal.isVisible()).toBe(true)

    // 닫히는 도중에 다시 누르면 즉시 새로 열린다
    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledTimes(2)
    expect(countDevNoticeTrack()).toBe(2)
  })

  it('등록된 공지사항이 없을 때의 안내 토스트도 같은 방식으로 닫히고 통계가 늘지 않는다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 5, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: [] })
    const { container } = renderNewTab()
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1))
    await flushQueries()

    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 등록된 공지사항이 없습니다.',
        customClass: {
          popup: 'glass-toast app-notice-toast',
          title: 'glass-toast-title',
        },
      }),
    )
    expect(countDevNoticeTrack()).toBe(1)

    fireEvent.click(getNoticeButton(container))
    expect(Swal.close).toHaveBeenCalledTimes(1)
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(countDevNoticeTrack()).toBe(1)
    expect(useSettingStore.getState().lastSeenNoticeId).toBe(5)
  })

  it('N3: X 버튼이나 타이머로 닫힌 뒤에는 한 번만 눌러도 바로 열린다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1))
    await flushQueries()

    fireEvent.click(getNoticeButton(container))
    expect(Swal.fire).toHaveBeenCalledTimes(1)

    // 외부(X 버튼 또는 60초 타이머)에 의해 토스트가 닫힌 상태
    mockSwalPopup = null

    fireEvent.click(getNoticeButton(container))
    expect(Swal.close).not.toHaveBeenCalled()
    expect(Swal.fire).toHaveBeenCalledTimes(2)
    expect(countDevNoticeTrack()).toBe(2)
  })

  it('N4: 북마크·설정 등 다른 토스트가 떠 있을 때 누르면 닫지 않고 공지를 연다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1))
    await flushQueries()

    // 다른 토스트(app-notice-toast 클래스 없음)가 떠 있는 상태
    const otherToast = document.createElement('div')
    otherToast.className = 'swal2-popup glass-toast'
    mockSwalPopup = otherToast

    fireEvent.click(getNoticeButton(container))
    expect(Swal.close).not.toHaveBeenCalled()
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(Swal.fire).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '📢 새 공지입니다',
      }),
    )
    expect(countDevNoticeTrack()).toBe(1)
  })

  it('N5: 빠르게 여러 번 눌러도 열림·닫힘이 어긋나지 않고 열릴 때만 통계를 보낸다', async () => {
    useSettingStore.setState({ lastSeenNoticeId: 7, hasHydrated: true })
    axios.get.mockResolvedValueOnce({ data: sampleNotices })
    const { container } = renderNewTab()
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1))
    await flushQueries()

    // 1: 열기, 2: 닫기, 3: 닫히는 중 열기, 4: 닫기, 5: 닫히는 중 열기
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(getNoticeButton(container))
    }
    expect(Swal.fire).toHaveBeenCalledTimes(3)
    expect(Swal.close).toHaveBeenCalledTimes(2)
    expect(countDevNoticeTrack()).toBe(3)
  })
})
