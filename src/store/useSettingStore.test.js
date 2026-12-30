import { describe, it, expect, vi, afterEach } from 'vitest'

const STORE_KEY = 'hufs-clock-settings'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 사용자가 이미 설정을 마친 상태(디스크에 저장돼 있는 실제 데이터)를 흉내낸다.
// 이 값이 어떤 상황에서도 기본값으로 덮어써지지 않아야 한다.
function makeSavedState() {
  return JSON.stringify({
    state: {
      isDarkMode: true,
      selectedCampus: 'GLOBAL',
      userName: '테스트유저',
      enterYear: '20',
      inCartCourse: [],
      lastSeenNoticeId: 3,
      customBookmarkCount: 6,
      isBookmarkPinned: true,
      userLink: [
        { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        { id: 4, hotLinkName: '내가 추가한 북마크', hotLink: 'https://example.com', custom: true },
      ],
    },
    version: 1,
  })
}

// 인메모리 디스크를 가진 가짜 chrome.storage.local.
// jsdom에는 chrome이 없어서, 주입하지 않으면 localStorage 분기만 타고
// 실제 버그가 있는 chrome.storage 경로가 전혀 검증되지 않는다.
function createFakeChrome({ initial = {}, getBehavior = 'ok', getDelayMs = 0 } = {}) {
  const disk = { ...initial }
  const listeners = []

  const local = {
    get: vi.fn(async (name) => {
      if (getDelayMs) await sleep(getDelayMs)
      if (getBehavior === 'reject') throw new Error('storage read failed')
      return name in disk ? { [name]: disk[name] } : {}
    }),
    set: vi.fn(async (obj) => {
      Object.assign(disk, obj)
      const changes = {}
      for (const [key, newValue] of Object.entries(obj)) changes[key] = { newValue }
      listeners.forEach((cb) => cb(changes, 'local'))
    }),
    remove: vi.fn(async (name) => {
      delete disk[name]
    }),
  }

  return {
    chrome: {
      storage: {
        local,
        onChanged: { addListener: (cb) => listeners.push(cb) },
      },
    },
    disk,
    local,
  }
}

// 스토어는 import 시점에 하이드레이션을 시작하는 싱글턴이므로,
// 테스트마다 모듈 레지스트리를 비워 새 인스턴스(=새 탭)를 만든다.
async function loadStore() {
  vi.resetModules()
  const mod = await import('./useSettingStore.js')
  return mod.default
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useSettingStore 스토리지 안전성', () => {
  it('스토리지 읽기가 실패하면 디스크의 기존 설정을 덮어쓰지 않는다', async () => {
    const saved = makeSavedState()
    const { chrome, disk, local } = createFakeChrome({
      initial: { [STORE_KEY]: saved },
      getBehavior: 'reject',
    })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()
    await sleep(50)

    // 읽기 실패 후 앱이 평소처럼 setter를 호출하는 상황
    store.getState().setLastSeenNoticeId(99)
    await sleep(50)

    expect(local.set).not.toHaveBeenCalled()
    expect(disk[STORE_KEY]).toBe(saved)
  })

  it('저장된 JSON이 손상돼도 디스크의 기존 값을 덮어쓰지 않는다', async () => {
    const corrupted = '{"state":{"userName":"타'
    const { chrome, disk, local } = createFakeChrome({
      initial: { [STORE_KEY]: corrupted },
    })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()
    await sleep(50)

    store.getState().setCampus('SEOUL')
    await sleep(50)

    expect(local.set).not.toHaveBeenCalled()
    expect(disk[STORE_KEY]).toBe(corrupted)
  })

  it('복원이 끝나기 전에 setter가 호출돼도 저장된 설정이 살아남는다', async () => {
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: makeSavedState() },
      getDelayMs: 100,
    })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()

    // 공지 알림 훅처럼, 복원이 끝나기 전에 발생하는 쓰기
    store.getState().setLastSeenNoticeId(99)

    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    expect(store.getState().userName).toBe('테스트유저')
    expect(store.getState().selectedCampus).toBe('GLOBAL')
    expect(JSON.parse(disk[STORE_KEY]).state.userName).toBe('테스트유저')
  })

  it('읽기가 실패하면 hasHydrated가 false로 유지된다', async () => {
    const { chrome } = createFakeChrome({
      initial: { [STORE_KEY]: makeSavedState() },
      getBehavior: 'reject',
    })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()
    await sleep(50)

    expect(store.getState().hasHydrated).toBe(false)
  })

  it('정상 복원 시 저장된 설정을 불러오고 이후 변경도 저장된다', async () => {
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: makeSavedState() },
    })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    expect(store.getState().selectedCampus).toBe('GLOBAL')
    expect(store.getState().customBookmarkCount).toBe(6)
    expect(store.getState().userLink.find((l) => l.id === 4).hotLinkName).toBe('내가 추가한 북마크')

    store.getState().setCampus('SEOUL')
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.selectedCampus).toBe('SEOUL'),
      { timeout: 2000 }
    )
  })

  it('탭이 여러 개 열려 있어도 다른 탭의 변경을 덮어쓰지 않는다', async () => {
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: makeSavedState() },
    })
    vi.stubGlobal('chrome', chrome)

    // 탭 A가 먼저 열려서 복원을 마친다
    const tabA = await loadStore()
    await vi.waitFor(() => expect(tabA.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // 이후 탭 B가 열려 설정을 변경한다
    const tabB = await loadStore()
    await vi.waitFor(() => expect(tabB.getState().hasHydrated).toBe(true), { timeout: 2000 })
    tabB.getState().setCampus('SEOUL')

    // 탭 A가 다른 탭의 변경을 전달받아야 한다 (onChanged 동기화가 없으면 GLOBAL로 남아 실패)
    await vi.waitFor(
      () => expect(tabA.getState().selectedCampus).toBe('SEOUL'),
      { timeout: 2000 }
    )

    // 동기화된 뒤 탭 A에서 다른 설정을 건드려도 탭 B의 변경을 지우지 않는다
    tabA.getState().changeBg()
    await sleep(100)

    const finalState = JSON.parse(disk[STORE_KEY]).state
    expect(finalState.selectedCampus).toBe('SEOUL')
    expect(finalState.bgIndex).toBe(1) // 탭 A의 변경도 함께 살아있다
  })
})

describe('배경 순환 (bgIndex)', () => {
  it('isDarkMode만 있고 bgIndex가 없는 구버전 저장 데이터도 나머지 설정이 그대로 보존된다', async () => {
    const legacy = JSON.parse(makeSavedState())
    legacy.state.inCartCourse = [{ c_id: '123' }]
    expect(legacy.state.bgIndex).toBeUndefined()
    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: JSON.stringify(legacy) } })
    vi.stubGlobal('chrome', chrome)

    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    const s = store.getState()
    expect(s.bgIndex).toBe(0)
    expect(s.userName).toBe('테스트유저')
    expect(s.enterYear).toBe('20')
    expect(s.selectedCampus).toBe('GLOBAL')
    expect(s.inCartCourse).toEqual([{ c_id: '123' }])
    expect(s.userLink).toEqual(legacy.state.userLink)
    expect(s.customBookmarkCount).toBe(6)

    // 이후 저장돼도 사용자 데이터가 남아 있다
    s.changeBg()
    await vi.waitFor(() => expect(JSON.parse(disk[STORE_KEY]).state.bgIndex).toBe(1), { timeout: 2000 })
    const saved = JSON.parse(disk[STORE_KEY])
    expect(saved.version).toBe(1)
    expect(saved.state.userName).toBe('테스트유저')
    expect(saved.state.userLink).toEqual(legacy.state.userLink)
    expect(saved.state.inCartCourse).toEqual([{ c_id: '123' }])
  })

  it('changeBg가 순환하고 마지막 다음은 0으로 돌아온다', async () => {
    const { chrome } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    const { CAMPUS_DATA } = await import('../constants/campusConfig.js')
    for (const campus of ['SEOUL', 'GLOBAL']) {
      const count = CAMPUS_DATA[campus].background.length
      expect(count).toBe(campus === 'GLOBAL' ? 5 : 4) // SEOUL: 낮·밤·눈·노을, GLOBAL: 낮·밤·눈·낮2·백년관
      store.setState({ selectedCampus: campus, bgIndex: 0 })
      const seen = []
      for (let i = 0; i < count; i += 1) {
        seen.push(store.getState().bgIndex)
        store.getState().changeBg()
      }
      expect(seen).toEqual(Array.from({ length: count }, (_, i) => i))
      expect(store.getState().bgIndex).toBe(0)
    }
  })

  it('범위를 벗어나거나 숫자가 아닌 bgIndex는 보정된다', async () => {
    const { resolveBgIndex } = await import('../constants/campusConfig.js')
    expect(resolveBgIndex(0, 2)).toBe(0)
    expect(resolveBgIndex(1, 2)).toBe(1)
    expect(resolveBgIndex(5, 2)).toBe(1)
    expect(resolveBgIndex(-1, 2)).toBe(1)
    for (const bad of ['1', null, undefined, NaN, 1.5, {}, Infinity]) {
      expect(resolveBgIndex(bad, 2)).toBe(0)
    }

    const { chrome } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    store.setState({ selectedCampus: 'SEOUL', bgIndex: 'abc' })
    store.getState().changeBg()
    expect(store.getState().bgIndex).toBe(1)
    store.setState({ bgIndex: 3 }) // 마지막 사진 → 처음
    store.getState().changeBg()
    expect(store.getState().bgIndex).toBe(0)
    store.setState({ bgIndex: 99 }) // 범위 밖이어도 유효 범위 안으로 들어온다
    store.getState().changeBg()
    expect(store.getState().bgIndex).toBeLessThan(4) // SEOUL 4장
  })
})

describe('M1. 2026년 7월 이전 버전을 쓰던 학생 (버전 0 저장본)', () => {
  it('업데이트 뒤 새 탭을 열어도 저장된 값이 상태와 디스크에 모두 남고 없던 항목은 기본값으로 채워진다', async () => {
    // Given: customBookmarkCount, bgIndex, isBookmarkPinned, lastSeenNoticeId가 없는 버전 0 저장본을 준비한다
    const legacyV0State = {
      selectedCampus: 'SEOUL',
      userName: '외대생',
      enterYear: '22',
      inCartCourse: [{ c_id: 'C001', c_name: '자료구조' }],
      userLink: [
        { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        { id: 4, hotLinkName: '내 북마크', hotLink: 'https://example.org', custom: true },
      ],
    }
    const { chrome, disk } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({ state: legacyV0State, version: 0 }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 업데이트 뒤 새 탭을 열어 복원을 마친다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)

    // Then: 저장된 값이 화면 상태와 디스크에 모두 남아 있고, 없던 항목은 기본값이다
    const state = store.getState()
    expect(state.userName).toBe('외대생')
    expect(state.enterYear).toBe('22')
    expect(state.selectedCampus).toBe('SEOUL')
    expect(state.inCartCourse).toEqual(legacyV0State.inCartCourse)
    expect(state.userLink).toEqual(legacyV0State.userLink)
    expect(state.customBookmarkCount).toBe(4)
    expect(state.bgIndex).toBe(0)
    expect(state.isBookmarkPinned).toBe(false)
    expect(state.lastSeenNoticeId).toBeNull()

    const persisted = JSON.parse(disk[STORE_KEY])
    expect(persisted.state.userName).toBe('외대생')
    expect(persisted.state.enterYear).toBe('22')
    expect(persisted.state.selectedCampus).toBe('SEOUL')
    expect(persisted.state.inCartCourse).toEqual(legacyV0State.inCartCourse)
    expect(persisted.state.userLink).toEqual(legacyV0State.userLink)
    expect(persisted.state.customBookmarkCount).toBe(4)
    expect(persisted.state.bgIndex).toBe(0)
    expect(persisted.state.isBookmarkPinned).toBe(false)
    expect(persisted.state.lastSeenNoticeId).toBeNull()
  })
})

describe('M2. 더 높은 버전 번호의 저장본', () => {
  it('현재 버전보다 높은 버전(2) 저장본으로 새 탭을 열어도 값이 그대로 남아 있다', async () => {
    // Given: 현재 version(1)보다 높은 version 2 저장본을 준비한다
    const v2State = {
      selectedCampus: 'GLOBAL',
      userName: '상위버전유저',
      enterYear: '24',
      bgIndex: 2,
      inCartCourse: [{ c_id: 'C002', c_name: '운영체제' }],
      lastSeenNoticeId: 10,
      customBookmarkCount: 8,
      isBookmarkPinned: true,
      userLink: [
        { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        { id: 4, hotLinkName: '상위 북마크', hotLink: 'https://hufs.ac.kr', custom: true },
      ],
    }
    const { chrome, disk } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({ state: v2State, version: 2 }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 열어 복원을 마친다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)

    // Then: 저장된 값이 화면 상태와 디스크에 모두 그대로 남아 있다
    const state = store.getState()
    expect(state.userName).toBe('상위버전유저')
    expect(state.enterYear).toBe('24')
    expect(state.selectedCampus).toBe('GLOBAL')
    expect(state.bgIndex).toBe(2)
    expect(state.inCartCourse).toEqual(v2State.inCartCourse)
    expect(state.lastSeenNoticeId).toBe(10)
    expect(state.customBookmarkCount).toBe(8)
    expect(state.isBookmarkPinned).toBe(true)
    expect(state.userLink).toEqual(v2State.userLink)

    const persisted = JSON.parse(disk[STORE_KEY])
    expect(persisted.state.userName).toBe('상위버전유저')
    expect(persisted.state.selectedCampus).toBe('GLOBAL')
    expect(persisted.state.inCartCourse).toEqual(v2State.inCartCourse)
    expect(persisted.state.userLink).toEqual(v2State.userLink)
  })
})

describe('M3. 버전 1 저장본', () => {
  it('버전 1 저장본으로 새 탭을 열면 기존과 동일하게 복원된다', async () => {
    // Given: 현재와 동일한 version 1 저장본을 준비한다
    const saved = makeSavedState()
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: saved },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 열어 복원을 마친다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)

    // Then: 기존과 동일하게 모든 설정이 복원되고 디스크에도 유지된다
    const state = store.getState()
    expect(state.selectedCampus).toBe('GLOBAL')
    expect(state.userName).toBe('테스트유저')
    expect(state.enterYear).toBe('20')
    expect(state.lastSeenNoticeId).toBe(3)
    expect(state.customBookmarkCount).toBe(6)
    expect(state.isBookmarkPinned).toBe(true)
    expect(state.userLink.find((l) => l.id === 4).hotLinkName).toBe('내가 추가한 북마크')

    const persisted = JSON.parse(disk[STORE_KEY])
    expect(persisted.version).toBe(1)
    expect(persisted.state.userName).toBe('테스트유저')
    expect(persisted.state.selectedCampus).toBe('GLOBAL')
  })
})
