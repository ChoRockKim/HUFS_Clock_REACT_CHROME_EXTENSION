import { describe, it, expect } from 'vitest'
import {
  MIN_ZOOM,
  MAX_ZOOM,
  clampCrop,
  cropToRect,
  outputSize,
  isLowRes,
  panCrop,
  zoomCrop,
} from './bgCrop'

describe('bgCrop', () => {
  it('P1. 가로·세로·정사각·파노라마 사진을 끝까지 끌고 확대해도 틀에 빈 곳이 없고 조각이 원본 안에 있다', () => {
    // Given: 가로, 세로, 정사각, 파노라마 4종 사진과 16:9 틀
    const aspect = 16 / 9
    const images = [
      { label: '가로', w: 1920, h: 1080 },
      { label: '세로', w: 1080, h: 1920 },
      { label: '정사각', w: 1500, h: 1500 },
      { label: '파노라마', w: 4800, h: 900 },
    ]

    for (const { w, h } of images) {
      let crop = { cx: 0.5, cy: 0.5, zoom: 1, aspect }

      // When: 여러 배율(1, 2.5, 4, 초과값 10)로 확대하고 사방으로 끝까지 끈다
      for (const targetZoom of [1, 2.5, 4, 10]) {
        for (const anchor of [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.5 },
          { x: 1, y: 1 },
        ]) {
          crop = zoomCrop(crop, targetZoom, w, h, anchor)
          expect(crop.zoom).toBeGreaterThanOrEqual(MIN_ZOOM)
          expect(crop.zoom).toBeLessThanOrEqual(MAX_ZOOM)

          for (const [dx, dy] of [
            [10000, 10000],
            [-10000, -10000],
            [10000, -10000],
            [-10000, 10000],
          ]) {
            const panned = panCrop(crop, dx, dy, 800, 450, w, h)
            const rect = cropToRect(panned, w, h)

            // Then: 조각이 원본 경계 안에 완전히 들어가고 틀 비율을 유지한다
            expect(rect.sx).toBeGreaterThanOrEqual(0)
            expect(rect.sy).toBeGreaterThanOrEqual(0)
            expect(rect.sw).toBeGreaterThan(0)
            expect(rect.sh).toBeGreaterThan(0)
            expect(rect.sx + rect.sw).toBeLessThanOrEqual(w + 1e-6)
            expect(rect.sy + rect.sh).toBeLessThanOrEqual(h + 1e-6)
            expect(rect.sw / rect.sh).toBeCloseTo(aspect, 4)
          }
        }
      }
    }
  })

  it('숫자가 아닌 crop 값은 가운데(0.5)와 zoom 1로 보정된다', () => {
    const fixed = clampCrop({ cx: NaN, cy: 'bad', zoom: undefined, aspect: -1 }, 1920, 1080)
    expect(fixed.cx).toBe(0.5)
    expect(fixed.cy).toBe(0.5)
    expect(fixed.zoom).toBe(1)
    expect(fixed.aspect).toBeCloseTo(16 / 9, 5)
  })

  it('zoomCrop은 기준점(anchor) 아래의 원본 이미지 좌표를 고정한 채 확대한다', () => {
    const imgW = 3000
    const imgH = 2000
    const aspect = 16 / 9
    const anchor = { x: 0.25, y: 0.75 }
    const before = clampCrop({ cx: 0.5, cy: 0.5, zoom: 1.5, aspect }, imgW, imgH)
    const rectBefore = cropToRect(before, imgW, imgH)
    const imgPointBefore = {
      x: rectBefore.sx + anchor.x * rectBefore.sw,
      y: rectBefore.sy + anchor.y * rectBefore.sh,
    }

    const after = zoomCrop(before, 3, imgW, imgH, anchor)
    const rectAfter = cropToRect(after, imgW, imgH)
    const imgPointAfter = {
      x: rectAfter.sx + anchor.x * rectAfter.sw,
      y: rectAfter.sy + anchor.y * rectAfter.sh,
    }

    expect(imgPointAfter.x).toBeCloseTo(imgPointBefore.x, 4)
    expect(imgPointAfter.y).toBeCloseTo(imgPointBefore.y, 4)
  })

  it('P2. 1000px 사진을 자르면 결과가 조각보다 크지 않고 isLowRes가 true다', () => {
    // Given: 가로 1000px 사진과 화면 가로 1440px (devicePixelRatio가 2여도 곱하지 않는다)
    const imgW = 1000
    const imgH = 800
    const aspect = 16 / 9

    // When: zoom 1 및 zoom 2로 자르고 출력 크기와 저해상도 여부를 구한다
    const rectZoom1 = cropToRect({ cx: 0.5, cy: 0.5, zoom: 1, aspect }, imgW, imgH)
    const sizeZoom1 = outputSize(rectZoom1, aspect)

    const rectZoom2 = cropToRect({ cx: 0.5, cy: 0.5, zoom: 2, aspect }, imgW, imgH)
    const sizeZoom2 = outputSize(rectZoom2, aspect)

    // Then: 원본 조각보다 크게 늘리지 않으며 isLowRes는 true다
    expect(sizeZoom1.width).toBeLessThanOrEqual(rectZoom1.sw)
    expect(sizeZoom1.height).toBeLessThanOrEqual(rectZoom1.sh)
    expect(sizeZoom1.width).toBe(1000)

    expect(sizeZoom2.width).toBeLessThanOrEqual(rectZoom2.sw)
    expect(sizeZoom2.height).toBeLessThanOrEqual(rectZoom2.sh)
    expect(sizeZoom2.width).toBe(500)

    expect(isLowRes(rectZoom1, 1440)).toBe(true)
    expect(isLowRes(rectZoom2, 1440)).toBe(true)
    // 화면 가로(1000)와 같으면 devicePixelRatio와 무관하게 false
    expect(isLowRes(rectZoom1, 1000)).toBe(false)
  })
})
