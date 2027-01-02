import { test, expect, chromium } from '@playwright/test'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const EXT_PATH = path.resolve(__dirname, '../dist')
const STORAGE_KEY = 'hufs-clock-settings'
const CAMPUSES = [
  // count는 campusConfig.js의 캠퍼스별 배경 수, files는 순서대로 빌드 산출물 URL에 포함되는 원본 파일명 조각
  { key: 'SEOUL', label: '서울캠퍼스', count: 5, files: [null, null, 'seoul_snow', 'seoul_sunset', 'seoul_night2'] },
  { key: 'GLOBAL', label: '글로벌캠퍼스', count: 6, files: [null, null, 'global_snow', 'global_day2', 'global_centennial', 'global_night2'] },
]

const MOCK_SCHOOL_DATA = {
  timestamp: '2026-05-12T05:00:00',
  schedule: {
    first_start: '03.03',
    first_end: '06.19',
    second_start: '09.01',
    second_end: '12.20',
  },
  meals: [],
  notices: [],
}

const MOCK_LIBRARY = { data: { list: [] } }
const MOCK_WEATHER = {
  forecastTime: '2026-05-12 14:00',
  data: { temp: 22, sky: 1, rainType: 0, tmx: 25, tmn: 14, humidity: 45 },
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

async function launchWithExtension() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hufs-clock-e2e-bg-'))
  const executablePath = resolveChromiumExecutable()
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(executablePath ? { executablePath, headless: false } : { channel: 'chromium' }),
    viewport: { width: 1280, height: 800 },
    args: [
      ...(executablePath ? ['--headless=new', '--disable-gpu'] : []),
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      '--host-resolver-rules=MAP hufs-clock-api.vercel.app ~NOTFOUND,MAP lib.hufs.ac.kr ~NOTFOUND,MAP formspree.io ~NOTFOUND',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  })

  const networkAudit = { realApiRequests: 0 }

  // 페이지를 열기 전에 서버 요청을 가로채고 /api/track은 abort한다
  await context.route('https://hufs-clock-api.vercel.app/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/api/track') {
      return route.abort('blockedbyclient')
    }
    let body = {}
    if (pathname === '/api/app-notices') {
      body = []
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

  context.on('page', (page) => {
    page.on('response', (res) => {
      if (res.url().startsWith('https://hufs-clock-api.vercel.app/') && res.headers()['x-qa-mock'] !== '1') {
        networkAudit.realApiRequests += 1
      }
    })
  })

  return { context, userDataDir, appUrl: 'chrome://newtab', networkAudit }
}

function readSettings(page) {
  return page.evaluate(async (key) => {
    const result = await chrome.storage.local.get(key)
    return result[key] ? JSON.parse(result[key]).state : null
  }, STORAGE_KEY)
}

// .main-background-image-container는 1초짜리 transition이 있어서, 전환 중에는 cross-fade(...)로 읽힌다.
// 비교가 흔들리지 않도록 전환이 끝나 단일 url(...)이 된 값만 돌려준다.
async function currentBg(page) {
  const handle = page.locator('.main-background-image-container')
  let value = ''
  await expect
    .poll(async () => {
      value = await handle.evaluate((el) => getComputedStyle(el).backgroundImage)
      return value.startsWith('url(')
    })
    .toBe(true)
  return value
}

const bgButton = (page) => page.getByRole('button', { name: '배경변경' })
const bgDialog = (page) => page.getByRole('dialog', { name: '배경 선택' })
const defaultTile = (page, num) => bgDialog(page).getByRole('button', { name: `기본 사진 ${num}` })

test.beforeAll(() => {
  if (!fs.existsSync(path.join(EXT_PATH, 'manifest.json'))) {
    throw new Error('dist/ 빌드 결과가 없습니다. 먼저 `npm run build`를 실행하세요.')
  }
})

for (const { key, label, count: BG_COUNT, files } of CAMPUSES) {
  test.describe(`배경 선택 모달 — ${key}`, () => {
    let context
    let userDataDir
    let appUrl
    let networkAudit

    test.beforeEach(async () => {
      ;({ context, userDataDir, appUrl, networkAudit } = await launchWithExtension())
    })

    test.afterEach(async () => {
      expect(networkAudit.realApiRequests).toBe(0)
      await context?.close()
      if (userDataDir) fs.rmSync(userDataDir, { recursive: true, force: true })
    })

    test('모달에서 기본 사진을 고르면 배경이 바뀌고 모달은 열려 있다', async () => {
      const page = await context.newPage()
      await page.goto(appUrl)
      await page.getByRole('button', { name: label }).click()
      await expect(bgButton(page)).toBeVisible()
      await expect(bgButton(page)).toHaveText('배경변경')

      const first = await currentBg(page)
      expect(first).toContain('url(')
      const seen = [first]

      await bgButton(page).click()
      await expect(bgDialog(page)).toBeVisible()
      await expect(bgButton(page)).toHaveAttribute('aria-expanded', 'true')
      await expect(bgDialog(page).locator('.bg-tile')).toHaveCount(BG_COUNT)
      await expect(bgDialog(page).locator('.bg-tile-delete')).toHaveCount(0)
      await expect(bgDialog(page).getByRole('button', { name: '사진 올리기' })).toBeVisible()
      await expect(defaultTile(page, 1)).toHaveAttribute('aria-pressed', 'true')

      for (let i = 1; i < BG_COUNT; i += 1) {
        await defaultTile(page, i + 1).click()
        await expect.poll(() => currentBg(page)).not.toBe(seen[i - 1])
        await expect(bgDialog(page)).toBeVisible()
        await expect(defaultTile(page, i + 1)).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await readSettings(page))?.bgByCampus?.[key]).toBe(i)
        seen.push(await currentBg(page))
      }
      expect(new Set(seen).size).toBe(BG_COUNT) // 서로 다른 사진
      // 추가한 사진이 실제로 순서대로 적용되는지 (빌드 산출물 파일명에 원본 이름이 남는다)
      files.forEach((name, i) => {
        if (name) expect(seen[i]).toContain(name)
      })

      await defaultTile(page, 1).click() // 첫 사진으로 복귀
      await expect.poll(() => currentBg(page)).toBe(first)
      await expect.poll(async () => (await readSettings(page))?.bgByCampus?.[key]).toBe(0)

      await page.keyboard.press('Escape')
      await expect(bgDialog(page)).toBeHidden()
      await expect(bgButton(page)).toHaveAttribute('aria-expanded', 'false')
    })

    test('새로고침·새 탭을 열어도 선택한 배경이 유지된다', async () => {
      const page = await context.newPage()
      await page.goto(appUrl)
      await page.getByRole('button', { name: label }).click()
      const first = await currentBg(page)
      await bgButton(page).click()
      await expect(bgDialog(page)).toBeVisible()
      await defaultTile(page, 2).click()
      await expect.poll(() => currentBg(page)).not.toBe(first)
      const chosen = await currentBg(page)
      await expect.poll(async () => (await readSettings(page))?.bgByCampus?.[key]).toBe(1)

      await page.reload()
      await expect(bgButton(page)).toBeVisible()
      await expect.poll(() => currentBg(page)).toBe(chosen)

      await page.close()
      const reopened = await context.newPage()
      await reopened.goto(appUrl)
      await expect(bgButton(reopened)).toBeVisible()
      await expect.poll(() => currentBg(reopened)).toBe(chosen)
    })

    test('isDarkMode만 있는 구버전 저장 데이터로 열어도 북마크·이름이 보존된다', async () => {
      const legacy = {
        state: {
          isDarkMode: true,
          selectedCampus: key,
          userName: '구버전유저',
          enterYear: '21',
          inCartCourse: [],
          lastSeenNoticeId: null,
          customBookmarkCount: 4,
          isBookmarkPinned: false,
          userLink: [
            { id: 0, hotLinkName: '🏛️ 홈페이지', hotLink: 'https://www.hufs.ac.kr', custom: false },
            { id: 1, hotLinkName: '✏️ E-class', hotLink: 'https://eclass.hufs.ac.kr', custom: false },
            { id: 2, hotLinkName: '📖 종정시', hotLink: 'https://wis.hufs.ac.kr', custom: false },
            { id: 3, hotLinkName: '🏢 Ability', hotLink: 'https://hufsability.hufs.ac.kr', custom: false },
            { id: 4, hotLinkName: '내북마크', hotLink: 'https://example.com', custom: true },
          ],
        },
        version: 1,
      }

      // 구버전 데이터를 미리 넣어 두고, 그 페이지를 닫은 뒤 새로 연다
      const seeder = await context.newPage()
      await seeder.goto(appUrl)
      await seeder.waitForSelector('.intro-container, .bg-change-btn')
      await seeder.waitForTimeout(200)
      await seeder.evaluate(
        ([k, v]) => chrome.storage.local.set({ [k]: v }),
        [STORAGE_KEY, JSON.stringify(legacy)],
      )
      await seeder.waitForTimeout(100)
      await seeder.close()

      const page = await context.newPage()
      await page.goto(appUrl)
      await expect(bgButton(page)).toBeVisible()
      await expect(page.getByText('내북마크')).toBeVisible()
      expect(await currentBg(page)).toContain('url(')

      // 모달에서 배경을 바꿔 저장이 일어나게 한 뒤에도 데이터가 남아 있어야 한다
      await bgButton(page).click()
      await expect(bgDialog(page)).toBeVisible()
      await defaultTile(page, 2).click()
      await expect.poll(async () => (await readSettings(page))?.bgByCampus?.[key]).toBe(1)
      const saved = await readSettings(page)
      expect(saved.userName).toBe('구버전유저')
      expect(saved.enterYear).toBe('21')
      expect(saved.selectedCampus).toBe(key)
      expect(saved.userLink).toEqual(legacy.state.userLink)

      await page.reload()
      await expect(page.getByText('내북마크')).toBeVisible()
    })
  })
}
