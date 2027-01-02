import { test, expect, chromium } from '@playwright/test'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'
import { sentence } from '../src/components/TodaySentence/Greeting.js'
import { menuArray } from '../src/components/RandomMenu/MenuList.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const EXT_PATH = path.resolve(__dirname, '../dist')
const STORAGE_KEY = 'hufs-clock-settings'
const FIXED_TIME_ISO = '2026-05-12T14:00:00+09:00'

const MOCK_SCHOOL_DATA = {
  timestamp: '2026-05-12T05:00:00',
  schedule: {
    first_start: '03.03',
    first_end: '06.19',
    second_start: '09.01',
    second_end: '12.20',
  },
  meals: [
    {
      time: '중식 (11:30~14:00)',
      menus: [
        { name: '치즈돈까스', price: '5,500원' },
        { name: '김치찌개', price: '5,000원' },
        { name: '제육덮밥', price: '5,500원' },
        { name: '순두부찌개', price: '5,000원' },
        { name: '비빔밥', price: '5,000원' },
        { name: '특선정식', price: '6,000원' },
      ],
    },
  ],
  notices: [
    { date: '2026.05.12', title: '[학사] 2026학년도 1학기 기말고사 시행 및 성적 공시 일정 안내', link: 'https://www.hufs.ac.kr/notice/1' },
    { date: '2026.05.11', title: '[장학] 2026-1학기 국가장학금 2차 신청 및 서류 제출 안내', link: 'https://www.hufs.ac.kr/notice/2' },
    { date: '2026.05.10', title: '[일반] 중앙도서관 기말고사 기간 열람실 24시간 연장 운영 안내', link: 'https://www.hufs.ac.kr/notice/3' },
  ],
}

const MOCK_LIBRARY = {
  data: {
    list: [
      { id: 1, name: '제1열람실', seats: { available: 42, total: 120 } },
      { id: 2, name: '제2열람실', seats: { available: 15, total: 80 } },
      { id: 3, name: '제3열람실', seats: { available: 60, total: 100 } },
      { id: 4, name: '노트북열람실', seats: { available: 10, total: 50 } },
    ],
  },
}

const MOCK_WEATHER = {
  forecastTime: '2026-05-12 14:00',
  data: { temp: 22, sky: 1, rainType: 0, tmx: 25, tmn: 14, humidity: 45 },
}

const MOCK_DEPTS = {
  major: [{ name: '컴퓨터공학부', code: 'A1CG1' }],
  liberal: [{ name: '전체', code: '3%' }],
  basic: [{ name: '기초교양', code: 'B001' }],
}

const MOCK_COURSES = [
  {
    c_id: 'T01010101',
    c_name: '자료구조와알고리즘',
    professor: '김교수',
    grade: '2',
    area: '전공',
    credit: '3',
    time: '월 1 2 3 (101)',
    capacity: '35/40',
    note: '테스트 강의',
  },
]

function makeSettings(campus, overrides = {}) {
  return {
    selectedCampus: campus,
    lastSeenNoticeId: 1,
    bgIndex: 0,
    userName: '홍길동',
    enterYear: '21',
    inCartCourse: [MOCK_COURSES[0]],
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
      { id: 8, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 9, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 10, hotLinkName: '북마크 추가', hotLink: '', custom: true },
      { id: 11, hotLinkName: '북마크 추가', hotLink: '', custom: true },
    ],
    ...overrides,
  }
}

function resolveChromiumExecutable() {
  if (env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && fs.existsSync(env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)) {
    return env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  }
  const defaultExec = chromium.executablePath()
  if (defaultExec && fs.existsSync(defaultExec)) {
    return defaultExec
  }
  const mac1148 = path.join(
    os.homedir(),
    'Library/Caches/ms-playwright/chromium-1148/chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  )
  if (fs.existsSync(mac1148)) {
    return mac1148
  }
  return undefined
}

async function launchMockedExtension(viewport = { width: 1280, height: 720 }) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hufs-clock-e2e-small-'))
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

  const networkAudit = { realApiRequests: 0, trackAborted: 0 }

  // 페이지를 열기 전에 모든 서버 요청을 가로채고 /api/track은 abort한다
  await context.route('https://hufs-clock-api.vercel.app/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/api/track') {
      networkAudit.trackAborted += 1
      return route.abort('blockedbyclient')
    }
    let body = {}
    if (pathname === '/api/app-notices') {
      body = [{ id: 2, message: 'v2.2.5 작은 창 보정 공지 테스트 메시지입니다.' }]
    } else if (pathname === '/api/data' || pathname === '/api/global/data') {
      body = MOCK_SCHOOL_DATA
    } else if (pathname === '/api/library') {
      body = MOCK_LIBRARY
    } else if (pathname === '/api/weather') {
      body = MOCK_WEATHER
    } else if (pathname === '/api/timetable/depts') {
      body = MOCK_DEPTS
    } else if (pathname === '/api/timetable') {
      body = MOCK_COURSES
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

  async function openNewTab({ fixedTime = FIXED_TIME_ISO } = {}) {
    const page = await context.newPage()
    page.on('response', (res) => {
      if (res.url().startsWith('https://hufs-clock-api.vercel.app/') && res.headers()['x-qa-mock'] !== '1') {
        networkAudit.realApiRequests += 1
      }
    })
    await page.addInitScript(() => {
      Math.random = () => 0
    })
    if (fixedTime) {
      await page.clock.setFixedTime(new Date(fixedTime))
    }
    await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' })
    await page.evaluate(() => document.fonts.ready)
    return page
  }

  async function seedStorage(settingsObj) {
    const page = await openNewTab({ fixedTime: null })
    await page.waitForSelector('.intro-container, .show-meal-btn', { timeout: 15000 })
    await page.waitForTimeout(200)
    await page.evaluate(
      async ({ key, val }) => {
        localStorage.clear()
        if (val === null) {
          await chrome.storage.local.clear()
        } else {
          await chrome.storage.local.set({ [key]: JSON.stringify({ state: val, version: 1 }) })
        }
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

  return { context, openNewTab, seedStorage, close, networkAudit }
}

async function goToSlide(page, index) {
  await page.locator('.swiper').evaluate((el, idx) => {
    el.swiper.update()
    el.swiper.slideTo(idx, 0)
  }, index)
  await page.waitForTimeout(300)
}

test.beforeAll(() => {
  if (!fs.existsSync(path.join(EXT_PATH, 'manifest.json'))) {
    throw new Error('dist/ 빌드 결과가 없습니다. 먼저 `npm run build`를 실행하세요.')
  }
})

test.describe('작은 창 보정 (S1~S15 대표 크기)', () => {
  let session

  test.beforeEach(async () => {
    session = await launchMockedExtension()
  })

  test.afterEach(async () => {
    expect(session.networkAudit.realApiRequests).toBe(0)
    await session.close()
  })

  test('S1: 1366px 이상에서는 작은 창 보정이 적용되지 않고 데스크톱 배치를 유지한다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h, expectedWidgetTop] of [
      [1366, 768, 134],
      [1440, 900, 200],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)

      const mainMetrics = await page.evaluate(() => {
        const ts = getComputedStyle(document.querySelector('.today-sentence'))
        const date = getComputedStyle(document.querySelector('.notice-table-row .notice-table-date'))
        const root = getComputedStyle(document.getElementById('root'))
        return {
          todayWidth: ts.width,
          dateWhiteSpace: date.whiteSpace,
          rootMinWidth: root.minWidth,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      expect(mainMetrics.todayWidth).toBe('500px')
      expect(mainMetrics.dateWhiteSpace).toBe('normal')
      expect(mainMetrics.rootMinWidth).toBe('0px')
      expect(mainMetrics.overflowX).toBeLessThanOrEqual(0)

      await goToSlide(page, 1)
      await page.locator('.menu-button').click()
      await page.waitForTimeout(150)
      const subMetrics = await page.evaluate(() => {
        const widget = document.querySelector('.widget-main-container')
        const sug = document.querySelector('.menu-suggest')
        const sugSpan = document.querySelector('.menu-suggest span')
        return {
          widgetTop: Math.round(widget.getBoundingClientRect().top),
          menuFontSize: getComputedStyle(sug).fontSize,
          menuSpanFontSize: getComputedStyle(sugSpan).fontSize,
        }
      })
      expect(subMetrics.widgetTop).toBe(expectedWidgetTop)
      expect(subMetrics.menuFontSize).toBe('24px')
      expect(subMetrics.menuSpanFontSize).toBe('18px')

      await goToSlide(page, 0)
    }
    await page.close()
  })

  test('S2: 900~1365px에서 오늘의 문장 전체가 시계, 오른쪽 위 버튼, 공지와 겹치지 않는다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h] of [
      [900, 700],
      [1024, 768],
      [1365, 720],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)

      const result = await page.evaluate((sentences) => {
        const el = document.querySelector('.today-sentence')
        const clockRight = document.querySelector('.current-time-container').getBoundingClientRect().right
        const noticeBtnLeft = document.querySelector('.show-notice-btn').getBoundingClientRect().left
        const noticeBoxTop = document.querySelector('.Notice-table-container').getBoundingClientRect().top
        const range = document.createRange()
        const oldHtml = el.innerHTML
        const collisions = []

        for (const text of sentences) {
          el.innerHTML = `21학번 홍길동님!<br>${text}`
          range.selectNodeContents(el)
          const r = range.getBoundingClientRect()
          if (r.left < clockRight || r.right > noticeBtnLeft || r.bottom > noticeBoxTop) {
            collisions.push({
              text,
              left: Math.round(r.left),
              clockRight: Math.round(clockRight),
              right: Math.round(r.right),
              noticeBtnLeft: Math.round(noticeBtnLeft),
              bottom: Math.round(r.bottom),
              noticeBoxTop: Math.round(noticeBoxTop),
            })
          }
        }
        el.innerHTML = oldHtml
        return { collisions }
      }, sentence)

      expect(result.collisions, `${w}x${h}에서 겹친 문장`).toEqual([])
    }
    await page.close()
  })

  test('S3: 900~1365px에서 공지 날짜가 한 줄이고 제목과 2px 이상 떨어진다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h] of [
      [900, 700],
      [1280, 720],
      [1365, 720],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)

      const metrics = await page.evaluate(() => {
        const row = document.querySelector('.notice-table-row')
        const dateCell = row.querySelector('.notice-table-date')
        const titleText = row.querySelector('.notice-title-text')
        const range = document.createRange()
        range.selectNodeContents(dateCell)
        const rects = Array.from(range.getClientRects())
        const dateTextRect = range.getBoundingClientRect()
        const dateCellRect = dateCell.getBoundingClientRect()
        const titleRect = titleText.getBoundingClientRect()
        return {
          lineCount: rects.length,
          cellGap: dateCellRect.right - dateTextRect.right,
          titleGap: titleRect.left - dateTextRect.right,
        }
      })

      expect(metrics.lineCount, `${w}x${h} 날짜 줄 수`).toBe(1)
      expect(metrics.cellGap, `${w}x${h} 날짜 셀 여유`).toBeGreaterThanOrEqual(2)
      expect(metrics.titleGap, `${w}x${h} 날짜-제목 간격`).toBeGreaterThanOrEqual(2)
    }
    await page.close()
  })

  test('S4: 랜덤메뉴 전체가 메뉴 뽑기 버튼과 겹치지 않는다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')
    await goToSlide(page, 1)
    await page.locator('.menu-button').click()
    await page.waitForSelector('.menu-suggest')

    for (const w of [900, 1280, 1365, 1366]) {
      await page.setViewportSize({ width: w, height: 720 })
      await page.waitForTimeout(250)

      const result = await page.evaluate((menus) => {
        const sug = document.querySelector('.menu-suggest')
        const btnLeft = document.querySelector('.menu-button').getBoundingClientRect().left
        const range = document.createRange()
        let minGap = Infinity
        let worstMenu = ''
        for (const name of menus) {
          sug.firstChild.data = `${name}!`
          range.selectNodeContents(sug)
          const gap = btnLeft - range.getBoundingClientRect().right
          if (gap < minGap) {
            minGap = gap
            worstMenu = name
          }
        }
        return { minGap, worstMenu }
      }, menuArray)

      expect(result.minGap, `${w}px 최악 메뉴(${result.worstMenu}) 여유`).toBeGreaterThan(0)
    }
    await page.close()
  })

  test('S5: 900~1365px(높이 600/700/900)에서 개발자 공지 토스트가 시계, 공지 카드, 오른쪽 위 버튼과 겹치지 않고 창 안에 있다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')
    await page.setViewportSize({ width: 900, height: 600 })
    await page.waitForTimeout(200)
    await page.locator('.show-notice-btn').click()
    await page.waitForSelector('.glass-toast')
    await page.waitForTimeout(450)

    for (const w of [900, 1024, 1280, 1365]) {
      for (const h of [600, 700, 900]) {
        await page.setViewportSize({ width: w, height: h })
        await page.waitForTimeout(150)

        const metrics = await page.evaluate(() => {
          const slide = document.querySelectorAll('.swiper-slide')[0]
          const toast = document.querySelector('.glass-toast').getBoundingClientRect()
          const targets = [
            '.current-time-container',
            '.Notice-table-container',
            '.show-notice-wrap',
            '.show-meal-btn',
            '.bg-change-btn',
          ].map((sel) => {
            const r = slide.querySelector(sel).getBoundingClientRect()
            const ow = Math.min(toast.right, r.right) - Math.max(toast.left, r.left)
            const oh = Math.min(toast.bottom, r.bottom) - Math.max(toast.top, r.top)
            return {
              sel,
              overlap: ow > 0.5 && oh > 0.5,
              ow: Number(ow.toFixed(1)),
              oh: Number(oh.toFixed(1)),
            }
          })
          return {
            vw: window.innerWidth,
            vh: window.innerHeight,
            toast: {
              left: Number(toast.left.toFixed(1)),
              top: Number(toast.top.toFixed(1)),
              right: Number(toast.right.toFixed(1)),
              bottom: Number(toast.bottom.toFixed(1)),
            },
            targets,
          }
        })

        expect(metrics.toast.left, `${w}x${h} 토스트 좌측 창 안`).toBeGreaterThanOrEqual(0)
        expect(metrics.toast.top, `${w}x${h} 토스트 상단 창 안`).toBeGreaterThanOrEqual(0)
        expect(metrics.toast.right, `${w}x${h} 토스트 우측 창 안`).toBeLessThanOrEqual(metrics.vw)
        expect(metrics.toast.bottom, `${w}x${h} 토스트 하단 창 안`).toBeLessThanOrEqual(metrics.vh)

        for (const item of metrics.targets) {
          expect(item.overlap, `${w}x${h} 토스트와 ${item.sel} 겹침 (${item.ow}x${item.oh})`).toBe(false)
        }
      }
    }
    await page.locator('.swal2-close').click().catch(() => {})
    await page.close()
  })

  test('S6: 낮은 높이 창(960x600, 1366x630, 1280x600)에서 위젯 상자가 시계를 덮지 않고 아래가 잘리지 않는다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')
    await goToSlide(page, 1)

    for (const [w, h] of [
      [960, 600],
      [1366, 630],
      [1280, 600],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)

      const metrics = await page.evaluate(() => {
        const slide = document.querySelectorAll('.swiper-slide')[1]
        const clock = slide.querySelector('.current-time-container').getBoundingClientRect()
        const widget = slide.querySelector('.widget-main-container').getBoundingClientRect()
        return {
          clockBottom: clock.bottom,
          widgetTop: widget.top,
          widgetBottom: widget.bottom,
          vh: window.innerHeight,
        }
      })

      expect(metrics.widgetTop, `${w}x${h} 위젯 top >= 시계 bottom`).toBeGreaterThanOrEqual(metrics.clockBottom)
      expect(metrics.widgetBottom, `${w}x${h} 위젯 bottom <= 창 높이`).toBeLessThanOrEqual(metrics.vh)
    }
    await page.close()
  })

  test('S7: 900px 미만 창에서 배치 너비 900px, 함께 이동, 배경 유지, 세로 스크롤바 없음', async () => {
    // 1) 캠퍼스 선택 화면 (IntroSelect)
    await session.seedStorage(null)
    const introPage = await session.openNewTab()
    await introPage.waitForSelector('.intro-container')
    await introPage.setViewportSize({ width: 768, height: 900 })
    await introPage.waitForTimeout(300)

    const introBefore = await introPage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      titleLeft: document.querySelector('.main-title').getBoundingClientRect().left,
      logoLeft: document.querySelector('.logo-image').getBoundingClientRect().left,
    }))
    await introPage.evaluate(() => window.scrollTo(9999, 0))
    await introPage.waitForTimeout(150)
    const introAfter = await introPage.evaluate(() => {
      const container = document.querySelector('.intro-container').getBoundingClientRect()
      return {
        scrollX: window.scrollX,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
        titleLeft: document.querySelector('.main-title').getBoundingClientRect().left,
        logoLeft: document.querySelector('.logo-image').getBoundingClientRect().left,
        containerRight: container.right,
        vw: window.innerWidth,
      }
    })
    expect(introBefore.scrollWidth).toBe(900)
    expect(introAfter.scrollWidth).toBe(900)
    expect(introAfter.scrollHeight).toBeLessThanOrEqual(introAfter.clientHeight)
    expect(introAfter.scrollX).toBeGreaterThan(0)
    expect(Math.round(introBefore.titleLeft - introAfter.titleLeft)).toBe(Math.round(introAfter.scrollX))
    expect(Math.round(introBefore.logoLeft - introAfter.logoLeft)).toBe(Math.round(introAfter.scrollX))
    expect(introAfter.containerRight).toBeGreaterThanOrEqual(introAfter.vw - 1)
    await introPage.close()

    // 2) 첫 화면 & 두 번째 화면
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h] of [
      [768, 900],
      [640, 700],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)

      // 첫 화면
      await goToSlide(page, 0)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(150)
      const mainBefore = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clockLeft: document.querySelector('.current-time-container').getBoundingClientRect().left,
        bgBtnRight: document.querySelector('.bg-change-btn').getBoundingClientRect().right,
      }))
      await page.evaluate(() => window.scrollTo(9999, 0))
      await page.waitForTimeout(150)
      const mainAfter = await page.evaluate(() => {
        const bg = document.querySelector('.main-background-image-container').getBoundingClientRect()
        return {
          scrollX: window.scrollX,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          clientHeight: document.documentElement.clientHeight,
          clockLeft: document.querySelector('.current-time-container').getBoundingClientRect().left,
          bgBtnRight: document.querySelector('.bg-change-btn').getBoundingClientRect().right,
          bgLeft: bg.left,
          bgRight: bg.right,
          vw: window.innerWidth,
        }
      })
      expect(mainBefore.scrollWidth, `${w}x${h} 첫 화면 배치 너비`).toBe(900)
      expect(mainAfter.scrollWidth, `${w}x${h} 첫 화면 스크롤 후 너비`).toBe(900)
      expect(mainAfter.scrollHeight).toBeLessThanOrEqual(mainAfter.clientHeight)
      expect(Math.round(mainBefore.clockLeft - mainAfter.clockLeft)).toBe(Math.round(mainAfter.scrollX))
      expect(Math.round(mainBefore.bgBtnRight - mainAfter.bgBtnRight)).toBe(Math.round(mainAfter.scrollX))
      expect(mainAfter.bgBtnRight).toBeLessThanOrEqual(mainAfter.vw)
      expect(mainAfter.bgLeft).toBeLessThanOrEqual(0)
      expect(mainAfter.bgRight).toBeGreaterThanOrEqual(mainAfter.vw - 1)

      // 두 번째 화면
      await goToSlide(page, 1)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(150)
      const subBefore = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        widgetLeft: document.querySelector('.widget-main-container').getBoundingClientRect().left,
      }))
      await page.evaluate(() => window.scrollTo(9999, 0))
      await page.waitForTimeout(150)
      const subAfter = await page.evaluate(() => ({
        scrollX: window.scrollX,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
        widgetLeft: document.querySelector('.widget-main-container').getBoundingClientRect().left,
      }))
      expect(subBefore.scrollWidth, `${w}x${h} 두 번째 화면 배치 너비`).toBe(900)
      expect(subAfter.scrollWidth).toBe(900)
      expect(subAfter.scrollHeight).toBeLessThanOrEqual(subAfter.clientHeight)
      expect(Math.round(subBefore.widgetLeft - subAfter.widgetLeft)).toBe(Math.round(subAfter.scrollX))
    }
    await page.close()
  })

  test('S8: 900px 이상에서 모든 화면과 팝업에 가로 스크롤바가 없다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h] of [
      [900, 700],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(250)

      const checkNoHScroll = async (label) => {
        const diff = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(diff, `${w}x${h} ${label} 가로 스크롤`).toBeLessThanOrEqual(0)
      }

      await goToSlide(page, 0)
      await checkNoHScroll('첫 화면')

      await page.locator('.show-meal-btn').click()
      await page.waitForTimeout(250)
      await checkNoHScroll('학식 팝업')
      await page.locator('.show-meal-btn').click()

      await page.locator('.setting-btn').click()
      await page.waitForTimeout(250)
      await checkNoHScroll('설정 팝업')
      await page.locator('.setting-btn').click()

      await page.locator('.link-btn-container').dispatchEvent('mouseover')
      await page.waitForTimeout(300)
      await checkNoHScroll('바로가기 패널')

      await goToSlide(page, 1)
      await checkNoHScroll('두 번째 화면')

      await page.locator('.turn-on-search').click()
      await page.waitForTimeout(250)
      await checkNoHScroll('시간표 검색')
      await page.locator('.turn-on-search').click()

      await page.locator('.dev-intro-btn').click()
      await page.waitForTimeout(250)
      await checkNoHScroll('개발자 소개')
      await page.locator('.dev-intro-btn').click()
    }
    await page.close()
  })

  test('S9(세로 휠): 768x700에서 세로 휠(deltaY)은 다음 화면으로 넘긴다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab({ fixedTime: null })
    await page.waitForSelector('.notice-table-row')
    await page.setViewportSize({ width: 768, height: 700 })
    await page.waitForTimeout(400)

    await page.mouse.move(400, 350)
    await page.mouse.wheel(0, 120)
    await page.waitForTimeout(600)
    const afterVert = await page.evaluate(() => ({
      activeIndex: document.querySelector('.swiper').swiper.activeIndex,
    }))
    expect(afterVert.activeIndex).toBe(1)
    await page.close()
  })

  test('S9(가로 휠): 768x700에서 가로 휠(deltaX)은 옆으로만 밀리고 화면이 넘어가지 않는다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab({ fixedTime: null })
    await page.waitForSelector('.notice-table-row')
    await page.setViewportSize({ width: 768, height: 700 })
    await page.waitForTimeout(400)

    await page.mouse.move(400, 350)
    await page.mouse.wheel(120, 0)
    await page.waitForTimeout(600)
    const afterHoriz = await page.evaluate(() => ({
      scrollX: window.scrollX,
      activeIndex: document.querySelector('.swiper').swiper.activeIndex,
    }))
    expect(afterHoriz.scrollX).toBeGreaterThan(0)
    expect(afterHoriz.activeIndex).toBe(0)
    await page.close()
  })

  test('S11: 599px 이하에서는 캠퍼스 선택 전후 모두 PC로 접속해주세요!만 정가운데 한 줄로 보이고 스크롤바가 없다', async () => {
    for (const settings of [makeSettings('SEOUL'), null]) {
      const label = settings ? '캠퍼스 선택 후' : '캠퍼스 선택 전'
      await session.seedStorage(settings)
      const page = await session.openNewTab()
      await page.waitForSelector('.mobile-only-notice', { state: 'attached' })

      for (const [w, h] of [
        [320, 568],
        [390, 844],
        [599, 800],
      ]) {
        await page.setViewportSize({ width: w, height: h })
        await page.waitForSelector('.mobile-only-notice', { state: 'visible' })
        await page.waitForTimeout(150)

        const metrics = await page.evaluate(() => {
          const notice = document.querySelector('.mobile-only-notice')
          const cs = getComputedStyle(notice)
          const range = document.createRange()
          range.selectNodeContents(notice)
          const rects = Array.from(range.getClientRects())
          const r = range.getBoundingClientRect()
          return {
            bodyText: document.body.innerText.trim(),
            display: cs.display,
            fontSize: cs.fontSize,
            bgColor: cs.backgroundColor,
            lineCount: rects.length,
            dx: Math.abs((r.left + r.right) / 2 - window.innerWidth / 2),
            dy: Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2),
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            overflowY: document.documentElement.scrollHeight - window.innerHeight,
          }
        })

        expect(metrics.bodyText, `${label} ${w}x${h} 보이는 글자`).toBe('PC로 접속해주세요!')
        expect(metrics.display).toBe('flex')
        expect(metrics.fontSize).toBe('24px')
        expect(metrics.bgColor).toBe('rgb(0, 45, 86)')
        expect(metrics.lineCount, `${label} ${w}x${h} 줄 수`).toBe(1)
        expect(metrics.dx, `${label} ${w}x${h} 가로 중심 오차`).toBeLessThanOrEqual(1)
        expect(metrics.dy, `${label} ${w}x${h} 세로 중심 오차`).toBeLessThanOrEqual(1)
        expect(metrics.overflowX, `${label} ${w}x${h} 가로 스크롤`).toBeLessThanOrEqual(0)
        expect(metrics.overflowY, `${label} ${w}x${h} 세로 스크롤`).toBeLessThanOrEqual(0)
      }
      await page.close()
    }
  })

  test('S12: 600, 768, 1440px에서는 모바일 안내가 보이지 않고 원래 화면이 나온다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.waitForSelector('.notice-table-row')

    for (const [w, h] of [
      [600, 800],
      [768, 900],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(200)

      const state = await page.evaluate(() => ({
        noticeDisplay: getComputedStyle(document.querySelector('.mobile-only-notice')).display,
        appDisplay: getComputedStyle(document.querySelector('.app-container')).display,
        scrollWidth: document.documentElement.scrollWidth,
      }))
      expect(state.noticeDisplay, `${w}px 안내 display`).toBe('none')
      expect(state.appDisplay, `${w}px 앱 display`).not.toBe('none')
      if (w < 900) {
        expect(state.scrollWidth, `${w}px 최소 배치 너비`).toBe(900)
      }
    }
    await page.close()
  })

  test('S13: 1440px에서 설정 입력과 토스트가 뜬 상태로 390px로 줄였다가 넓히면 입력 내용이 유지된다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForSelector('.notice-table-row')

    await page.locator('.setting-btn').click()
    await page.waitForTimeout(250)
    await page.locator('#input-name').fill('입력중이름')
    await page.locator('.show-notice-btn').click()
    await page.waitForSelector('.glass-toast')
    await page.waitForTimeout(200)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    const narrowed = await page.evaluate(() => ({
      bodyText: document.body.innerText.trim(),
      swalDisplay: document.querySelector('.swal2-container')
        ? getComputedStyle(document.querySelector('.swal2-container')).display
        : 'none',
    }))
    expect(narrowed.bodyText).toBe('PC로 접속해주세요!')
    expect(narrowed.swalDisplay).toBe('none')

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(200)
    const restored = await page.evaluate(() => ({
      inputValue: document.querySelector('#input-name').value,
      settingOpen: document.querySelector('.setting-container').classList.contains('appear'),
      noticeDisplay: getComputedStyle(document.querySelector('.mobile-only-notice')).display,
    }))
    expect(restored.inputValue).toBe('입력중이름')
    expect(restored.settingOpen).toBe(true)
    expect(restored.noticeDisplay).toBe('none')
    await page.close()
  })

  test('S14: 390px에서 Tab을 여러 번 눌러도 숨은 버튼이나 입력칸에 초점이 가지 않는다', async () => {
    await session.seedStorage(makeSettings('SEOUL'))
    const page = await session.openNewTab()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForSelector('.mobile-only-notice')
    await page.waitForTimeout(200)

    const focusedTags = []
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab')
      const tag = await page.evaluate(() => document.activeElement?.tagName || 'NONE')
      focusedTags.push(tag)
    }
    expect(focusedTags.every((tag) => tag === 'BODY' || tag === 'HTML')).toBe(true)
    await page.close()
  })

  test('S15: 1440px 두 번째 화면(및 시간표 검색)을 390px로 줄였다 넓혀도 위치가 유지되고 세로 휠로 첫 화면 복귀된다', async () => {
    for (const openSearch of [false, true]) {
      const label = openSearch ? '시간표 검색 열림' : '기본 두 번째 화면'
      await session.seedStorage(makeSettings('SEOUL'))
      const page = await session.openNewTab({ fixedTime: null })
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForSelector('.notice-table-row')

      await goToSlide(page, 1)
      if (openSearch) {
        await page.locator('.turn-on-search').click()
        await page.waitForSelector('.search-main-container')
      }
      await page.waitForTimeout(300)

      const before = await page.evaluate((withSearch) => {
        const sw = document.querySelector('.swiper').swiper
        const w = document.querySelector('.widget-main-container').getBoundingClientRect()
        const s = withSearch ? document.querySelector('.search-main-container')?.getBoundingClientRect() : null
        return {
          activeIndex: sw.activeIndex,
          translate: sw.translate,
          widget: { left: Math.round(w.left), top: Math.round(w.top), width: Math.round(w.width), height: Math.round(w.height) },
          search: s ? { left: Math.round(s.left), top: Math.round(s.top), width: Math.round(s.width), height: Math.round(s.height) } : null,
        }
      }, openSearch)

      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(250)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(400)

      const after = await page.evaluate((withSearch) => {
        const sw = document.querySelector('.swiper').swiper
        const w = document.querySelector('.widget-main-container').getBoundingClientRect()
        const s = withSearch ? document.querySelector('.search-main-container')?.getBoundingClientRect() : null
        return {
          activeIndex: sw.activeIndex,
          translate: sw.translate,
          widget: { left: Math.round(w.left), top: Math.round(w.top), width: Math.round(w.width), height: Math.round(w.height) },
          search: s ? { left: Math.round(s.left), top: Math.round(s.top), width: Math.round(s.width), height: Math.round(s.height) } : null,
        }
      }, openSearch)

      expect(after.activeIndex, `${label} activeIndex`).toBe(1)
      expect(after.translate, `${label} translate`).toBe(before.translate)
      expect(after.widget, `${label} widget rect`).toEqual(before.widget)
      if (openSearch) {
        expect(after.search, `${label} search rect`).toEqual(before.search)
      }

      // 세로 휠로 첫 화면으로 복귀 확인 (검색창/위젯 밖 빈 영역에서 휠)
      await page.mouse.move(100, 450)
      await page.mouse.wheel(0, -120)
      await page.waitForTimeout(700)
      const afterWheel = await page.evaluate(() => ({
        activeIndex: document.querySelector('.swiper').swiper.activeIndex,
        translate: document.querySelector('.swiper').swiper.translate,
      }))
      expect(afterWheel.activeIndex, `${label} 세로 휠 복귀 activeIndex`).toBe(0)
      await page.close()
    }
  })
})
