import { test, expect, chromium } from '@playwright/test'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const EXT_PATH = path.resolve(__dirname, '../dist')
const STORAGE_KEY = 'hufs-clock-settings'

const MOCK_SCHOOL_DATA = {
  timestamp: '2026-05-12T05:00:00',
  schedule: {
    first_start: '03.03',
    first_end: '06.19',
    second_start: '09.01',
    second_end: '12.20',
  },
  meals: [],
  notices: [
    { date: '2026.05.12', title: '[학사] 테스트 공지', link: 'https://www.hufs.ac.kr/notice/1' },
  ],
}

const MOCK_LIBRARY = { data: { list: [] } }
const MOCK_WEATHER = {
  forecastTime: '2026-05-12 14:00',
  data: { temp: 22, sky: 1, rainType: 0, tmx: 25, tmn: 14, humidity: 45 },
}

function makeSettings(overrides = {}) {
  return {
    selectedCampus: 'SEOUL',
    lastSeenNoticeId: 1,
    bgIndex: 0,
    userName: '홍길동',
    enterYear: '21',
    inCartCourse: [],
    customBookmarkCount: 4,
    isBookmarkPinned: false,
    userLink: [
      { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
      { id: 1, hotLinkName: '✏️ E-class', hotLink: 'https://eclass.hufs.ac.kr', custom: false },
      { id: 2, hotLinkName: '📖 종정시', hotLink: 'https://wis.hufs.ac.kr', custom: false },
      { id: 3, hotLinkName: '🏢 Ability', hotLink: 'https://hufsability.hufs.ac.kr', custom: false },
      { id: 4, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 5, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 6, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 7, hotLinkName: '북마크 추가', hotLink: '', custom: true },
    ],
    ...overrides,
  }
}

function resolveChromiumExecutable() {
  if (env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && fs.existsSync(env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)) {
    return env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  }
  const mac1148 = path.join(
    os.homedir(),
    'Library/Caches/ms-playwright/chromium-1148/chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  )
  if (fs.existsSync(mac1148)) {
    return mac1148
  }
  const defaultExec = chromium.executablePath()
  if (defaultExec && fs.existsSync(defaultExec)) {
    return defaultExec
  }
  return undefined
}

async function launchMockedExtension({
  notices = [{ id: 2, message: 'v2.2.5 공지 닫기 테스트 메시지입니다.' }],
  viewport = { width: 1440, height: 900 },
} = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hufs-clock-e2e-notice-'))
  const executablePath = resolveChromiumExecutable()
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(executablePath ? { executablePath, headless: false } : { channel: 'chromium' }),
    deviceScaleFactor: 1,
    timezoneId: 'Asia/Seoul',
    locale: 'ko-KR',
    viewport,
    args: [
      ...(executablePath ? ['--headless=new', '--disable-gpu'] : []),
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      '--host-resolver-rules=MAP hufs-clock-api.vercel.app ~NOTFOUND,MAP lib.hufs.ac.kr ~NOTFOUND,MAP formspree.io ~NOTFOUND',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  })

  const networkAudit = { realApiRequests: 0, trackEvents: [] }

  // 페이지를 열기 전에 서버 요청을 가로채고 /api/track은 이벤트만 기록한 뒤 abort한다
  await context.route('https://hufs-clock-api.vercel.app/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/api/track') {
      try {
        const payload = route.request().postDataJSON()
        for (const ev of payload?.events ?? []) {
          networkAudit.trackEvents.push(ev.name)
        }
      } catch {
        // 무시
      }
      return route.abort('blockedbyclient')
    }
    let body = {}
    if (pathname === '/api/app-notices') {
      body = notices
    } else if (pathname === '/api/data' || pathname === '/api/global/data') {
      body = MOCK_SCHOOL_DATA
    } else if (pathname === '/api/library') {
      body = MOCK_LIBRARY
    } else if (pathname === '/api/weather') {
      body = MOCK_WEATHER
    } else {
      return route.abort('failed')
    }
    return route.fulfill({
      status: 200,
      headers: { 'x-qa-mock': '1' },
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(body),
    })
  })
  await context.route('https://lib.hufs.ac.kr/**', (route) => route.abort('failed'))
  await context.route('https://formspree.io/**', (route) => route.abort('failed'))

  async function openNewTab({ installClock = false } = {}) {
    const page = await context.newPage()
    page.on('response', (res) => {
      if (res.url().startsWith('https://hufs-clock-api.vercel.app/') && res.headers()['x-qa-mock'] !== '1') {
        networkAudit.realApiRequests += 1
      }
    })
    if (installClock) {
      await page.clock.install({ time: new Date('2026-05-12T14:00:00+09:00') })
    }
    await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' })
    await page.evaluate(() => document.fonts.ready)
    return page
  }

  async function seedStorage(settingsObj) {
    const page = await openNewTab()
    await page.waitForSelector('.intro-container, .show-notice-btn', { timeout: 15000 })
    await page.waitForTimeout(200)
    await page.evaluate(
      async ({ key, val }) => {
        localStorage.clear()
        await chrome.storage.local.set({ [key]: JSON.stringify({ state: val, version: 1 }) })
      },
      { key: STORAGE_KEY, val: settingsObj },
    )
    await page.waitForTimeout(100)
    await page.close()
  }

  async function close() {
    await context.close()
    fs.rmSync(userDataDir, { recursive: true, force: true })
  }

  const devNoticeTrackCount = () => networkAudit.trackEvents.filter((n) => n === 'dev_notice_open').length

  return { openNewTab, seedStorage, close, networkAudit, devNoticeTrackCount }
}

test.beforeAll(() => {
  if (!fs.existsSync(path.join(EXT_PATH, 'manifest.json'))) {
    throw new Error('dist/ 빌드 결과가 없습니다. 먼저 `npm run build`를 실행하세요.')
  }
})

test.describe('개발자 공지 버튼으로 닫기 (N1~N6)', () => {
  test('N1·N2: 안 읽은 공지 열기 → 빨간 점 제거·통계 1회 → 다시 누르면 닫히고 통계 유지 → 다시 누르면 열림', async () => {
    const session = await launchMockedExtension()
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 1 }))
      const page = await session.openNewTab()
      const btn = page.locator('.show-notice-btn')

      await expect(page.locator('.notice-unread-badge')).toBeVisible()

      // N1: 첫 클릭으로 열기
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()
      await expect(page.locator('.notice-unread-badge')).toHaveCount(0)
      await expect.poll(() => session.devNoticeTrackCount()).toBe(1)

      // show 애니메이션 완료 대기
      await page.waitForTimeout(400)

      // N2: 열린 상태에서 다시 누르면 닫히고 통계는 늘지 않는다
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toHaveCount(0)
      await page.waitForTimeout(150)
      expect(session.devNoticeTrackCount()).toBe(1)

      // 다시 누르면 열리고 통계가 2회가 된다
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()
      await expect.poll(() => session.devNoticeTrackCount()).toBe(2)

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })

  test('N2(빈 공지): "등록된 공지사항이 없습니다." 토스트도 다시 누르면 닫히고 통계가 늘지 않는다', async () => {
    const session = await launchMockedExtension({ notices: [] })
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 1 }))
      const page = await session.openNewTab()
      const btn = page.locator('.show-notice-btn')
      await expect(btn).toBeVisible()

      await btn.click()
      const toast = page.locator('.glass-toast.app-notice-toast')
      await expect(toast).toBeVisible()
      await expect(toast).toContainText('등록된 공지사항이 없습니다.')
      await expect.poll(() => session.devNoticeTrackCount()).toBe(1)

      await page.waitForTimeout(400)
      await btn.click()
      await expect(toast).toHaveCount(0)
      await page.waitForTimeout(150)
      expect(session.devNoticeTrackCount()).toBe(1)

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })

  test('N3: X 버튼 또는 60초 타이머로 닫힌 뒤 한 번 누르면 바로 열린다', async () => {
    const session = await launchMockedExtension()
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 2 }))
      const page = await session.openNewTab({ installClock: true })
      const btn = page.locator('.show-notice-btn')
      await expect(btn).toBeVisible()

      // 1) X 버튼으로 닫기
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()
      await page.clock.runFor(400)
      await page.locator('.swal2-close').click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toHaveCount(0)

      // 한 번 누르면 바로 열린다
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()

      // 2) 60초 타이머로 닫히기
      await page.clock.fastForward(61000)
      await expect(page.locator('.glass-toast.app-notice-toast')).toHaveCount(0)

      // 한 번 누르면 바로 열린다
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()
      await expect.poll(() => session.devNoticeTrackCount()).toBe(3)

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })

  test('N4: 설정 경고 등 다른 토스트가 떠 있을 때 누르면 공지가 열린다', async () => {
    const session = await launchMockedExtension()
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 2 }))
      const page = await session.openNewTab()
      await expect(page.locator('.setting-btn')).toBeVisible()

      // 설정 팝업에서 빈 이름으로 저장해 다른 토스트를 띄운다
      await page.locator('.setting-btn').click()
      await page.waitForTimeout(300)
      await page.locator('.setting-save-btn').click()

      const otherToast = page.locator('.glass-toast')
      await expect(otherToast).toBeVisible()
      await expect(otherToast).toContainText('이름을 입력해주세요')
      await expect(page.locator('.glass-toast.app-notice-toast')).toHaveCount(0)

      // 개발자 공지 버튼을 누르면 닫지 않고 공지 토스트가 열린다
      await page.locator('.show-notice-btn').click()
      const noticeToast = page.locator('.glass-toast.app-notice-toast')
      await expect(noticeToast).toBeVisible()
      await expect(noticeToast).toContainText('v2.2.5 공지 닫기 테스트 메시지입니다.')
      await expect.poll(() => session.devNoticeTrackCount()).toBe(1)

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })

  test('N5: 공지가 열린 상태에서 빠르게 여러 번 눌러도 토스트가 겹치거나 멈춘 채 남지 않는다', async () => {
    const session = await launchMockedExtension()
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 2 }))
      const page = await session.openNewTab()
      const btn = page.locator('.show-notice-btn')
      await expect(btn).toBeVisible()

      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()

      // 닫힘 애니메이션(250ms) 도중을 포함해 빠르게 7번 연속 클릭 (짝수 번 = 닫힘으로 끝나야 함)
      for (let i = 0; i < 7; i += 1) {
        await btn.click()
        await page.waitForTimeout(45)
        const count = await page.locator('.swal2-popup').count()
        expect(count).toBeLessThanOrEqual(1)
      }

      // 애니메이션 종료 후 토스트가 멈춘 채 남지 않는다
      await page.waitForTimeout(500)
      await expect(page.locator('.swal2-container')).toHaveCount(0)
      await expect(page.locator('.swal2-popup')).toHaveCount(0)

      // 이후 정상적으로 다시 열리고 닫힌다
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toBeVisible()
      await page.waitForTimeout(400)
      await btn.click()
      await expect(page.locator('.glass-toast.app-notice-toast')).toHaveCount(0)

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })

  test('N6: 900, 1365, 1366, 1440px에서 토스트가 버튼을 덮지 않아 실제 마우스 클릭으로 닫을 수 있다', async () => {
    const session = await launchMockedExtension()
    try {
      await session.seedStorage(makeSettings({ lastSeenNoticeId: 2 }))
      const page = await session.openNewTab()
      const btn = page.locator('.show-notice-btn')
      await expect(btn).toBeVisible()

      for (const [w, h] of [
        [900, 700],
        [1365, 720],
        [1366, 768],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width: w, height: h })
        await page.waitForTimeout(200)

        await btn.click()
        const toast = page.locator('.glass-toast.app-notice-toast')
        await expect(toast, `${w}x${h} 열림`).toBeVisible()
        await page.waitForTimeout(400)

        const layout = await page.evaluate(() => {
          const t = document.querySelector('.glass-toast.app-notice-toast').getBoundingClientRect()
          const b = document.querySelector('.show-notice-btn').getBoundingClientRect()
          const ow = Math.min(t.right, b.right) - Math.max(t.left, b.left)
          const oh = Math.min(t.bottom, b.bottom) - Math.max(t.top, b.top)
          return {
            overlap: ow > 0.5 && oh > 0.5,
            vw: window.innerWidth,
            vh: window.innerHeight,
            t: { l: Math.round(t.left), r: Math.round(t.right), top: Math.round(t.top), bot: Math.round(t.bottom) },
            b: { l: Math.round(b.left), r: Math.round(b.right), top: Math.round(b.top), bot: Math.round(b.bottom) },
          }
        })
        expect(
          layout.overlap,
          `${w}x${h} 토스트가 버튼을 덮지 않음 (${JSON.stringify(layout)})`,
        ).toBe(false)

        // force 없이 실제 마우스 히트 테스트를 거쳐 클릭해 닫는다
        await btn.click()
        await expect(toast, `${w}x${h} 마우스 클릭 닫힘`).toHaveCount(0)
      }

      await page.close()
      expect(session.networkAudit.realApiRequests).toBe(0)
    } finally {
      await session.close()
    }
  })
})
