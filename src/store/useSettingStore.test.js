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
async function loadStoreModule() {
  vi.resetModules()
  return import('./useSettingStore.js')
}

async function loadStore() {
  const mod = await loadStoreModule()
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
    tabA.getState().setBgIndex(1)
    await sleep(100)

    const finalState = JSON.parse(disk[STORE_KEY]).state
    expect(finalState.selectedCampus).toBe('SEOUL')
    expect(finalState.bgByCampus.SEOUL).toBe(1) // 탭 A의 변경도 함께 살아있다
  })
})

describe('배경 선택 (bgByCampus / bgIndex)', () => {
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
    expect(s.bgByCampus).toEqual({})
    expect(s.userName).toBe('테스트유저')
    expect(s.enterYear).toBe('20')
    expect(s.selectedCampus).toBe('GLOBAL')
    expect(s.inCartCourse).toEqual([{ c_id: '123' }])
    expect(s.userLink).toEqual(legacy.state.userLink)
    expect(s.customBookmarkCount).toBe(6)

    // 이후 저장돼도 사용자 데이터가 남아 있다
    s.setBgIndex(1)
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus?.GLOBAL).toBe(1),
      { timeout: 2000 }
    )
    const saved = JSON.parse(disk[STORE_KEY])
    expect(saved.version).toBe(1)
    expect(saved.state.bgIndex).toBe(0)
    expect(saved.state.userName).toBe('테스트유저')
    expect(saved.state.userLink).toEqual(legacy.state.userLink)
    expect(saved.state.inCartCourse).toEqual([{ c_id: '123' }])
  })

  it('유효한 범위의 정수로 setBgIndex를 호출하면 현재 캠퍼스 칸에 저장된다', async () => {
    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    const { CAMPUS_DATA } = await import('../constants/campusConfig.js')
    for (const campus of ['SEOUL', 'GLOBAL']) {
      const count = CAMPUS_DATA[campus].background.length
      expect(count).toBe(campus === 'GLOBAL' ? 6 : 5) // SEOUL: 낮·밤·눈·노을·밤2, GLOBAL: 낮·밤·눈·낮2·백년관·밤2
      store.setState({ selectedCampus: campus, bgByCampus: {} })
      for (let i = 0; i < count; i += 1) {
        store.getState().setBgIndex(i)
        expect(store.getState().bgByCampus[campus]).toBe(i)
      }
      await vi.waitFor(
        () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus?.[campus]).toBe(count - 1),
        { timeout: 2000 }
      )
    }
  })

  it('U5. 범위 밖이나 정수가 아닌 값으로 setBgIndex를 호출하면 저장값이 그대로다', async () => {
    const { resolveBgIndex } = await import('../constants/campusConfig.js')
    expect(resolveBgIndex(0, 2)).toBe(0)
    expect(resolveBgIndex(1, 2)).toBe(1)
    expect(resolveBgIndex(5, 2)).toBe(1)
    expect(resolveBgIndex(-1, 2)).toBe(1)
    for (const bad of ['1', null, undefined, NaN, 1.5, {}, Infinity]) {
      expect(resolveBgIndex(bad, 2)).toBe(0)
    }

    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Given: 서울 캠퍼스(5장), 현재 bgByCampus.SEOUL은 2로 저장된 상태
    store.getState().setCampus('SEOUL')
    store.getState().setBgIndex(2)
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus?.SEOUL).toBe(2),
      { timeout: 2000 }
    )

    // When: 범위 밖(-1, 5, 99) 또는 정수가 아닌 값으로 setBgIndex 호출
    for (const invalid of [-1, 5, 99, 1.5, -0.5, '1', null, undefined, NaN, Infinity, -Infinity, {}]) {
      store.getState().setBgIndex(invalid)
      expect(store.getState().bgByCampus.SEOUL).toBe(2)
    }
    await sleep(50)

    // Then: 상태와 디스크 저장값이 그대로 2다
    expect(store.getState().bgByCampus.SEOUL).toBe(2)
    expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus.SEOUL).toBe(2)

    // 캠퍼스가 없는 상태(사진 0장)에서는 0도 무시한다
    store.setState({ selectedCampus: null, bgByCampus: { SEOUL: 2 } })
    store.getState().setBgIndex(0)
    expect(store.getState().bgByCampus).toEqual({ SEOUL: 2 })
  })

  it('C1. 서울에서 3번째를 고른 뒤 글로벌에서 5번째를 고르고 서울로 돌아오면 각 캠퍼스 선택이 그대로다', async () => {
    // Given: 서울 캠퍼스에서 3번째 사진(index 2)을 골랐다
    const { chrome } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const { default: store, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    store.getState().setCampus('SEOUL')
    store.getState().setBgIndex(2)
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(2)

    // When: 글로벌로 바꿔 5번째 사진(index 4)을 고르고 서울로 돌아온다
    store.getState().setCampus('GLOBAL')
    store.getState().setBgIndex(4)
    store.getState().setCampus('SEOUL')

    // Then: 서울은 3번째(2), 글로벌은 5번째(4) 그대로다
    expect(store.getState().bgByCampus).toEqual({ SEOUL: 2, GLOBAL: 4 })
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(2)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(4)
  })

  it('C2. bgIndex 2만 있는 2.2.5 저장본은 두 캠퍼스 모두 전과 같고 서울에서 새로 골라도 글로벌은 그대로다', async () => {
    // Given: bgIndex 2만 있고 bgByCampus가 없는 2.2.5 저장본
    const v225 = {
      state: {
        selectedCampus: 'SEOUL',
        userName: '업데이트유저',
        enterYear: '22',
        bgIndex: 2,
        inCartCourse: [],
        lastSeenNoticeId: null,
        customBookmarkCount: 4,
        isBookmarkPinned: false,
        userLink: [
          { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        ],
      },
      version: 1,
    }
    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: JSON.stringify(v225) } })
    vi.stubGlobal('chrome', chrome)

    // When: 업데이트 뒤 연다
    const { default: store, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 두 캠퍼스 모두 전과 같은 사진(index 2)이다
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(2)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(2)

    // When: 서울에서 새로 1번째 사진(index 0)을 고른다
    store.getState().setBgIndex(0)
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus?.SEOUL).toBe(0),
      { timeout: 2000 }
    )

    // Then: 서울은 0으로 바뀌고 글로벌은 기존 bgIndex(2)가 그대로 유지되며 bgIndex 필드는 덮어쓰지 않는다
    expect(store.getState().bgIndex).toBe(2)
    expect(JSON.parse(disk[STORE_KEY]).state.bgIndex).toBe(2)
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(0)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(2)
  })

  it('C3. bgByCampus가 객체가 아니거나 잘못된 칸이 섞여도 잘못된 칸만 버리고 다른 설정은 보존한다', async () => {
    const savedLinks = [
      { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
      { id: 4, hotLinkName: '소중한북마크', hotLink: 'https://keep.example', custom: true },
    ]

    // Given: bgByCampus가 null, 배열, 문자열인 경우
    for (const badMap of [null, [1, 2], 'SEOUL', 123]) {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: {
          [STORE_KEY]: JSON.stringify({
            state: {
              selectedCampus: 'SEOUL',
              userName: '홍길동',
              bgByCampus: badMap,
              userLink: savedLinks,
              unknownFutureField: { ok: true },
            },
            version: 1,
          }),
        },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: bgByCampus는 {}로 보정되고 나머지 설정과 모르는 필드는 그대로다
      expect(store.getState().bgByCampus).toEqual({})
      expect(store.getState().userName).toBe('홍길동')
      expect(store.getState().userLink).toEqual(savedLinks)
      expect(store.getState().unknownFutureField).toEqual({ ok: true })
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0][0]).toContain('bgByCampus')
      expect(warnSpy.mock.calls[0][0]).not.toContain('홍길동')
      warnSpy.mockRestore()
    }

    // Given: 정상 칸(SEOUL: 2)과 잘못된 칸(음수·소수·문자열·null)이 섞인 객체
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { chrome } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({
          state: {
            selectedCampus: 'SEOUL',
            userName: '보존유저',
            bgByCampus: {
              SEOUL: 2,
              GLOBAL: -1,
              BAD_FLOAT: 1.5,
              BAD_STR: '3',
              BAD_NULL: null,
            },
            userLink: savedLinks,
          },
          version: 1,
        }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 연다
    const { default: store, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 잘못된 칸만 버려지고 정상 칸과 이름·북마크는 그대로다
    expect(store.getState().bgByCampus).toEqual({ SEOUL: 2 })
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(2)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(0)
    expect(store.getState().userName).toBe('보존유저')
    expect(store.getState().userLink).toEqual(savedLinks)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0][0]).toContain('bgByCampus')
    warnSpy.mockRestore()
  })

  it('C5. 두 캠퍼스에서 고른 배경이 다시 불러온 뒤에도 남아 있다', async () => {
    // Given: 두 캠퍼스에서 각각 배경을 골라 저장한다
    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)

    const tab1 = await loadStore()
    await vi.waitFor(() => expect(tab1.getState().hasHydrated).toBe(true), { timeout: 2000 })

    tab1.getState().setCampus('SEOUL')
    tab1.getState().setBgIndex(3)
    tab1.getState().setCampus('GLOBAL')
    tab1.getState().setBgIndex(5)
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus).toEqual({ SEOUL: 3, GLOBAL: 5 }),
      { timeout: 2000 }
    )

    // When: 새 탭(새 스토어 인스턴스)으로 다시 불러온다
    const { default: tab2, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(tab2.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 두 캠퍼스의 선택이 모두 남아 있다
    expect(tab2.getState().bgByCampus).toEqual({ SEOUL: 3, GLOBAL: 5 })
    expect(getCampusBgIndex(tab2.getState(), 'SEOUL')).toBe(3)
    expect(getCampusBgIndex(tab2.getState(), 'GLOBAL')).toBe(5)
  })

  it('P7. 서울과 글로벌이 같은 내 사진을 쓸 때 지우면 두 칸 모두 0이 되고 다른 사진을 쓰는 칸은 그대로다', async () => {
    // Given: 서울과 글로벌이 같은 내 사진('photo-1')을 쓰고, 다른 칸은 다른 사진('photo-2')과 기본 사진(3)을 쓴다
    const { chrome, disk } = createFakeChrome({ initial: { [STORE_KEY]: makeSavedState() } })
    vi.stubGlobal('chrome', chrome)
    const { default: store, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    store.setState({ bgIndex: 4 })
    store.getState().setCampus('SEOUL')
    store.getState().setBgPhoto('photo-1')
    store.getState().setCampus('GLOBAL')
    store.getState().setBgPhoto('photo-1')
    store.setState((s) => ({
      bgByCampus: { ...s.bgByCampus, OTHER_MY: 'my:photo-2', OTHER_DEFAULT: 3 },
    }))

    // 내 사진일 때 getCampusBgIndex는 기존 bgIndex(4)가 아니라 대체 배경 0을 돌려준다
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(0)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(0)

    // When: 'photo-1'을 지운다
    store.getState().clearBgPhoto('photo-1')
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.bgByCampus?.SEOUL).toBe(0),
      { timeout: 2000 }
    )

    // Then: 서울과 글로벌은 0이 되고 다른 사진을 쓰던 칸은 그대로다
    expect(store.getState().bgByCampus).toEqual({
      SEOUL: 0,
      GLOBAL: 0,
      OTHER_MY: 'my:photo-2',
      OTHER_DEFAULT: 3,
    })
  })

  it('P8. bgByCampus에 my:<id>, 그냥 글, 숫자가 섞여 있으면 복원 시 my:<id>와 숫자만 남는다', async () => {
    // Given: bgByCampus에 정상 'my:<id>', 숫자, 잘못된 문자열('그냥 글', 'my:'), 음수가 섞여 있다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { chrome } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({
          state: {
            selectedCampus: 'SEOUL',
            bgIndex: 3,
            bgByCampus: {
              SEOUL: 'my:550e8400-e29b-41d4-a716-446655440000',
              GLOBAL: 2,
              PLAIN_TEXT: '그냥 글',
              EMPTY_MY: 'my:',
              NEGATIVE: -1,
            },
          },
          version: 1,
        }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 복원한다
    const { default: store, getCampusBgIndex } = await loadStoreModule()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 'my:<id>'와 0 이상 정수만 남고 잘못된 문자열·음수는 버려진다
    expect(store.getState().bgByCampus).toEqual({
      SEOUL: 'my:550e8400-e29b-41d4-a716-446655440000',
      GLOBAL: 2,
    })
    // 'my:' 값이면 getCampusBgIndex는 기존 bgIndex(3)가 아닌 0을 돌려준다
    expect(getCampusBgIndex(store.getState(), 'SEOUL')).toBe(0)
    expect(getCampusBgIndex(store.getState(), 'GLOBAL')).toBe(2)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0][0]).toContain('bgByCampus')
    warnSpy.mockRestore()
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

describe('D2. 정상 설정 무손실 보존', () => {
  it('커스텀 북마크 8개, 강의 3개, 이름·학번·캠퍼스·배경·핀·모르는 필드가 값과 순서 그대로 보존된다', async () => {
    // Given: 정상 설정(커스텀 북마크 8개, 강의 3개, 이름, 학번, 캠퍼스, 배경 순번, 핀, 모르는 필드)이 저장돼 있다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fullState = {
      selectedCampus: 'SEOUL',
      userName: '김외대',
      enterYear: '23',
      bgIndex: 2,
      bgByCampus: { SEOUL: 2, GLOBAL: 4 },
      lastSeenNoticeId: 7,
      customBookmarkCount: 8,
      isBookmarkPinned: true,
      unknownLegacyField: { keep: 'exact', order: [3, 1, 2] },
      inCartCourse: [
        { c_id: 'C101', c_name: '자료구조', time: '월 1 2 (101)' },
        { c_id: 'C102', c_name: '알고리즘', time: '수 3 4 (202)' },
        { c_id: 'C103', c_name: '운영체제', time: '금 5 6 (303)' },
      ],
      userLink: [
        { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        { id: 1, hotLinkName: '✏️ E-class', hotLink: 'https://eclass.hufs.ac.kr', custom: false },
        { id: 2, hotLinkName: '📖 종정시', hotLink: 'https://wis.hufs.ac.kr', custom: false },
        { id: 3, hotLinkName: '🏢 Ability', hotLink: 'https://hufsability.hufs.ac.kr', custom: false },
        { id: 4, hotLinkName: '북마크1', hotLink: 'https://one.example', custom: true },
        { id: 5, hotLinkName: '북마크2', hotLink: 'https://two.example', custom: true },
        { id: 6, hotLinkName: '북마크3', hotLink: 'https://three.example', custom: true },
        { id: 7, hotLinkName: '북마크4', hotLink: 'https://four.example', custom: true },
        { id: 8, hotLinkName: '북마크5', hotLink: 'https://five.example', custom: true },
        { id: 9, hotLinkName: '북마크6', hotLink: 'https://six.example', custom: true },
        { id: 10, hotLinkName: '북마크7', hotLink: 'https://seven.example', custom: true },
        { id: 11, hotLinkName: '북마크8', hotLink: 'https://eight.example', custom: true },
      ],
    }
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: JSON.stringify({ state: fullState, version: 1 }) },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 열어 복원을 마친다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)

    // Then: 저장값이 전과 완전히 같고 경고도 남기지 않는다
    const state = store.getState()
    expect(state.selectedCampus).toBe('SEOUL')
    expect(state.userName).toBe('김외대')
    expect(state.enterYear).toBe('23')
    expect(state.bgIndex).toBe(2)
    expect(state.bgByCampus).toEqual(fullState.bgByCampus)
    expect(state.lastSeenNoticeId).toBe(7)
    expect(state.customBookmarkCount).toBe(8)
    expect(state.isBookmarkPinned).toBe(true)
    expect(state.unknownLegacyField).toEqual({ keep: 'exact', order: [3, 1, 2] })
    expect(state.inCartCourse).toEqual(fullState.inCartCourse)
    expect(state.userLink).toEqual(fullState.userLink)
    expect(JSON.parse(disk[STORE_KEY]).state).toEqual(fullState)
    expect(warnSpy).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('원래 정상 배열이었던 userLink는 고정 링크가 일부 없어도 아무것도 채워 넣지 않는다', async () => {
    // Given: 고정 링크 1개와 커스텀 1개만 들어 있는 정상 배열이다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const normalPartialLinks = [
      { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
      { id: 4, hotLinkName: '내 북마크', hotLink: 'https://my.example', custom: true },
    ]
    const { chrome } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({
          state: { selectedCampus: 'SEOUL', userLink: normalPartialLinks },
          version: 1,
        }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 열어 복원을 마친다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 원래 배열 그대로 유지되고 경고가 없다
    expect(store.getState().userLink).toEqual(normalPartialLinks)
    expect(warnSpy).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

describe('D3. 깨진 userLink 보정 및 개인정보 미노출 경고', () => {
  it('문자열·숫자·null·빈 객체·살릴 항목 없는 배열이면 기본값으로 복구하되 이름과 시간표는 보존한다', async () => {
    const brokenCases = ['broken', 123, null, {}, { a: 'not-object' }, [null, 'bad', 42]]
    const courses = [{ c_id: 'C201', c_name: '컴퓨터구조', time: '화 2 3 (102)' }]

    for (const badUserLink of brokenCases) {
      // Given: userLink가 손상되었지만 이름·캠퍼스·시간표는 정상이다
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: {
          [STORE_KEY]: JSON.stringify({
            state: {
              selectedCampus: 'SEOUL',
              userName: '홍길동',
              enterYear: '22',
              inCartCourse: courses,
              userLink: badUserLink,
            },
            version: 1,
          }),
        },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: userLink가 기본값(고정 0~3 포함)으로 복구되고 나머지 필드는 살아 있으며 경고에는 필드명만 남는다
      const state = store.getState()
      expect(Array.isArray(state.userLink)).toBe(true)
      expect(state.userLink.map((l) => l.id).slice(0, 4)).toEqual([0, 1, 2, 3])
      expect(state.userName).toBe('홍길동')
      expect(state.enterYear).toBe('22')
      expect(state.inCartCourse).toEqual(courses)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0][0]).toContain('userLink')
      expect(warnSpy.mock.calls[0][0]).not.toContain('홍길동')
      warnSpy.mockRestore()
    }
  })

  it('항목을 담은 객체나 null이 섞인 배열이면 살릴 북마크를 유지하고 빠진 고정 링크(id 0~3)를 채운다', async () => {
    const privateBookmark = {
      id: 4,
      hotLinkName: '비밀북마크이름',
      hotLink: 'https://secret.private.example/token',
      custom: true,
    }
    const courses = [{ c_id: 'C301', c_name: '네트워크', time: '목 4 5 (404)' }]

    // Given: {0: {...}, 4: {...}} 객체 형태와 null이 섞인 배열 형태를 준비한다
    const salvageCases = [
      {
        0: { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
        4: privateBookmark,
      },
      [null, { id: 2, hotLinkName: '📖 종정시', hotLink: 'https://wis.hufs.ac.kr', custom: false }, 'bad', privateBookmark],
    ]

    for (const rawUserLink of salvageCases) {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: {
          [STORE_KEY]: JSON.stringify({
            state: {
              selectedCampus: 'GLOBAL',
              userName: '보존유저',
              inCartCourse: courses,
              userLink: rawUserLink,
            },
            version: 1,
          }),
        },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: 고정 링크 0~3이 모두 채워지고 살릴 북마크·이름·시간표가 유지되며 경고에 개인 값은 남지 않는다
      const state = store.getState()
      expect(state.userLink.every((l) => l && typeof l === 'object' && !Array.isArray(l))).toBe(true)
      expect(state.userLink.filter((l) => !l.custom).map((l) => l.id)).toEqual([0, 1, 2, 3])
      expect(state.userLink.find((l) => l.id === 4)).toEqual(privateBookmark)
      expect(state.userName).toBe('보존유저')
      expect(state.inCartCourse).toEqual(courses)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      const warnMsg = String(warnSpy.mock.calls[0][0])
      expect(warnMsg).toContain('userLink')
      expect(warnMsg).not.toContain('비밀북마크이름')
      expect(warnMsg).not.toContain('secret.private.example')
      warnSpy.mockRestore()
    }
  })
})

describe('D4. 깨진 inCartCourse, customBookmarkCount 및 저장본 전체 보정', () => {
  it('inCartCourse가 배열이 아니거나 null이 섞여도 보정되고 북마크는 그대로다', async () => {
    const savedLinks = [
      { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
      { id: 4, hotLinkName: '살아있는 북마크', hotLink: 'https://keep.example', custom: true },
    ]
    const courseA = { c_id: 'C401', c_name: '데이터베이스', time: '월 3 4 (105)' }

    const cases = [
      { raw: 'broken', expected: [] },
      { raw: null, expected: [] },
      { raw: {}, expected: [] },
      { raw: { 0: courseA, 1: null }, expected: [courseA] },
      { raw: [null, courseA, 'invalid'], expected: [courseA] },
    ]

    for (const { raw, expected } of cases) {
      // Given: inCartCourse가 깨졌고 userLink는 정상이다
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: {
          [STORE_KEY]: JSON.stringify({
            state: { selectedCampus: 'SEOUL', inCartCourse: raw, userLink: savedLinks },
            version: 1,
          }),
        },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: inCartCourse가 안전하게 보정되고 북마크는 그대로다
      expect(store.getState().inCartCourse).toEqual(expected)
      expect(store.getState().userLink).toEqual(savedLinks)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0][0]).toContain('inCartCourse')
      warnSpy.mockRestore()
    }
  })

  it('customBookmarkCount가 4~8의 짝수가 아니면 4로 되돌리고 북마크 데이터는 건드리지 않는다', async () => {
    const eightCustomLinks = [
      { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: 4 + i,
        hotLinkName: `커스텀${i + 1}`,
        hotLink: `https://c${i + 1}.example`,
        custom: true,
      })),
    ]

    for (const badCount of [0, 2, 3, 5, 7, 10, -4, '6', null, {}]) {
      // Given: customBookmarkCount가 잘못된 값이고 북마크 8개가 저장돼 있다
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: {
          [STORE_KEY]: JSON.stringify({
            state: {
              selectedCampus: 'SEOUL',
              customBookmarkCount: badCount,
              userLink: eightCustomLinks,
            },
            version: 1,
          }),
        },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: customBookmarkCount는 4로 보정되고 북마크 데이터 자체는 그대로 남는다
      expect(store.getState().customBookmarkCount).toBe(4)
      expect(store.getState().userLink).toEqual(eightCustomLinks)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0][0]).toContain('customBookmarkCount')
      warnSpy.mockRestore()
    }
  })

  it('저장본 state가 null이거나 객체가 아니면 기본값으로 복구한다', async () => {
    for (const badState of [null, 'broken', 123, [1, 2]]) {
      // Given: 저장본의 state 자체가 null 또는 비객체이다
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { chrome } = createFakeChrome({
        initial: { [STORE_KEY]: JSON.stringify({ state: badState, version: 1 }) },
      })
      vi.stubGlobal('chrome', chrome)

      // When: 새 탭을 연다
      const store = await loadStore()
      await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })

      // Then: 기본값으로 복구되어 크래시하지 않는다
      const state = store.getState()
      expect(state.selectedCampus).toBeNull()
      expect(state.inCartCourse).toEqual([])
      expect(state.customBookmarkCount).toBe(4)
      expect(state.userLink).toHaveLength(12)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      warnSpy.mockRestore()
    }
  })
})

describe('D5. 깨진 상태로 연 뒤 북마크를 추가하고 새 탭을 다시 열면 남아 있다', () => {
  it('D3 상태로 복구한 뒤 북마크를 추가하면 다음 새 탭에도 유지된다', async () => {
    // Given: userLink가 깨진 저장본으로 첫 새 탭을 연다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { chrome, disk } = createFakeChrome({
      initial: {
        [STORE_KEY]: JSON.stringify({
          state: { selectedCampus: 'SEOUL', userName: '재열기유저', userLink: 'broken' },
          version: 1,
        }),
      },
    })
    vi.stubGlobal('chrome', chrome)

    const tab1 = await loadStore()
    await vi.waitFor(() => expect(tab1.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // When: 북마크를 추가하고 새 탭(새 스토어 인스턴스)을 다시 연다
    tab1.getState().updateUserLink({
      id: 4,
      hotLinkName: '새로 추가한 북마크',
      hotLink: 'https://added.example',
      custom: true,
    })
    await vi.waitFor(
      () => expect(JSON.parse(disk[STORE_KEY]).state.userLink.find((l) => l.id === 4)?.hotLinkName).toBe('새로 추가한 북마크'),
      { timeout: 2000 }
    )

    const tab2 = await loadStore()
    await vi.waitFor(() => expect(tab2.getState().hasHydrated).toBe(true), { timeout: 2000 })

    // Then: 추가한 북마크와 기존 이름이 그대로 남아 있다
    expect(tab2.getState().userLink.find((l) => l.id === 4)).toEqual({
      id: 4,
      hotLinkName: '새로 추가한 북마크',
      hotLink: 'https://added.example',
      custom: true,
    })
    expect(tab2.getState().userName).toBe('재열기유저')
    warnSpy.mockRestore()
  })
})

describe('D6. 열린 탭에 다른 탭으로부터 깨진 값이 들어올 때 동기화', () => {
  it('onChanged로 깨진 값이 들어와 rehydrate돼도 상태가 보정되고 저장이 반복되지 않는다', async () => {
    // Given: 정상 상태로 열린 탭이 복원을 마쳤다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { chrome, local } = createFakeChrome({
      initial: { [STORE_KEY]: makeSavedState() },
    })
    vi.stubGlobal('chrome', chrome)

    const tab = await loadStore()
    await vi.waitFor(() => expect(tab.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)
    local.set.mockClear()

    // When: 다른 탭에서 깨진 userLink·inCartCourse·customBookmarkCount를 저장한다
    const corruptedFromOtherTab = JSON.stringify({
      state: {
        selectedCampus: 'SEOUL',
        userName: '다른탭유저',
        userLink: 'broken-from-other-tab',
        inCartCourse: null,
        customBookmarkCount: 99,
      },
      version: 1,
    })
    await local.set({ [STORE_KEY]: corruptedFromOtherTab })
    await sleep(100)

    // Then: 탭의 상태가 안전하게 보정되고, rehydrate로 인한 추가 저장(무한 루프)이 발생하지 않는다
    const state = tab.getState()
    expect(state.selectedCampus).toBe('SEOUL')
    expect(state.userName).toBe('다른탭유저')
    expect(Array.isArray(state.userLink)).toBe(true)
    expect(state.userLink.map((l) => l.id).slice(0, 4)).toEqual([0, 1, 2, 3])
    expect(state.inCartCourse).toEqual([])
    expect(state.customBookmarkCount).toBe(4)
    expect(state.hasHydrated).toBe(true)
    expect(local.set).toHaveBeenCalledTimes(1) // 외부 주입 1회만, 스토어의 되쓰기 0회
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

describe('D7. version 0 저장본 복원 호환성', () => {
  it('version 0 저장본에 깨진 필드가 있어도 나머지 설정이 모두 남아 있다', async () => {
    // Given: version 0 저장본에 정상 이름·캠퍼스·시간표와 깨진 userLink가 함께 있다
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const v0State = {
      selectedCampus: 'SEOUL',
      userName: '구버전학생',
      enterYear: '21',
      inCartCourse: [{ c_id: 'C701', c_name: '선형대수', time: '수 1 2 (101)' }],
      userLink: {
        4: { id: 4, hotLinkName: '구버전북마크', hotLink: 'https://v0.example', custom: true },
      },
    }
    const { chrome, disk } = createFakeChrome({
      initial: { [STORE_KEY]: JSON.stringify({ state: v0State, version: 0 }) },
    })
    vi.stubGlobal('chrome', chrome)

    // When: 새 탭을 연다
    const store = await loadStore()
    await vi.waitFor(() => expect(store.getState().hasHydrated).toBe(true), { timeout: 2000 })
    await sleep(50)

    // Then: 기존 설정과 살린 북마크가 모두 남고 고정 링크가 보완된다
    const state = store.getState()
    expect(state.selectedCampus).toBe('SEOUL')
    expect(state.userName).toBe('구버전학생')
    expect(state.enterYear).toBe('21')
    expect(state.inCartCourse).toEqual(v0State.inCartCourse)
    expect(state.userLink.filter((l) => !l.custom).map((l) => l.id)).toEqual([0, 1, 2, 3])
    expect(state.userLink.find((l) => l.id === 4)?.hotLinkName).toBe('구버전북마크')
    expect(JSON.parse(disk[STORE_KEY]).version).toBe(1)
    warnSpy.mockRestore()
  })
})
