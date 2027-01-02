import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  MAX_FILE_SIZE,
  BgImageError,
  validateFile,
  decodeFile,
  renderCrop,
  renderSource,
  withDecodedFile,
} from './bgImage'

function makeFile(bytes, name, type = '') {
  return new File([new Uint8Array(bytes)], name, { type })
}

function makeFakeSizedFile(size, leadingBytes = [0xff, 0xd8, 0xff, 0xe0], name = 'big.jpg') {
  const arr = new Uint8Array(leadingBytes)
  return {
    name,
    size,
    type: 'image/jpeg',
    slice(start = 0, end = arr.length) {
      return new Blob([arr.slice(start, Math.min(end, arr.length))])
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('bgImage', () => {
  it('P4. HEIC, 확장자만 jpg인 글 파일, 21MB, 빈 파일을 검사하면 각각 맞는 reason이 나온다', async () => {
    // Given: HEIC(ftypheic), 가짜 jpg 텍스트, 21MB 파일, 0바이트 파일
    // ISO BMFF: 4B size + 'ftyp' + 'heic'
    const heicBytes = [
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70, // ftyp
      0x68, 0x65, 0x69, 0x63, // heic
      0x00, 0x00, 0x00, 0x00,
    ]
    const heicRenamedJpg = makeFile(heicBytes, 'photo.jpg', 'image/jpeg')
    const fakeTextJpg = new File(['this is plain text, not jpeg'], 'fake.jpg', { type: 'image/jpeg' })
    const oversizeFile = makeFakeSizedFile(MAX_FILE_SIZE + 1024 * 1024) // 21MB
    const emptyFile = makeFile([], 'empty.jpg', 'image/jpeg')

    // When & Then
    expect(await validateFile(heicRenamedJpg)).toEqual({ ok: false, reason: 'heic' })
    expect(await validateFile(fakeTextJpg)).toEqual({ ok: false, reason: 'type' })
    expect(await validateFile(oversizeFile)).toEqual({ ok: false, reason: 'size' })
    expect(await validateFile(emptyFile)).toEqual({ ok: false, reason: 'empty' })
  })

  it('실제 JPG·PNG·WebP 바이트 시그니처는 통과한다', async () => {
    const jpg = makeFile([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'a.jpg')
    const png = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00], 'b.png')
    const webp = makeFile(
      [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38],
      'c.webp'
    )

    expect(await validateFile(jpg)).toEqual({ ok: true })
    expect(await validateFile(png)).toEqual({ ok: true })
    expect(await validateFile(webp)).toEqual({ ok: true })
  })

  it('P3. 8000px 사진을 저장하면 display 가로 2560 이하, source 긴 쪽 3840 이하이고 둘 다 webp 0.9로 요청된다', async () => {
    // Given: 8000x4500 가로 사진과 4000x8000 세로 사진 비트맵, 캔버스 인코딩 스파이
    const calls = []
    const origCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = origCreateElement(tag)
      if (tag === 'canvas') {
        const drawImage = vi.fn()
        el.getContext = vi.fn(() => ({
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          drawImage,
        }))
        el.toBlob = vi.fn((cb, type, quality) => {
          calls.push({ width: el.width, height: el.height, type, quality, drawImage })
          cb(new Blob(['webp-data'], { type: 'image/webp' }))
        })
      }
      return el
    })

    const landscape8k = { width: 8000, height: 4500, close: vi.fn() }
    const portrait8k = { width: 4000, height: 8000, close: vi.fn() }

    // When: display와 source를 각각 렌더링한다
    const displayBlob = await renderCrop(landscape8k, { cx: 0.5, cy: 0.5, zoom: 1, aspect: 16 / 9 })
    const sourceLandBlob = await renderSource(landscape8k)
    const sourcePortBlob = await renderSource(portrait8k)

    // Then: display 가로 <= 2560, source 긴 쪽 <= 3840, 모두 image/webp 0.9
    expect(displayBlob.type).toBe('image/webp')
    expect(sourceLandBlob.type).toBe('image/webp')
    expect(sourcePortBlob.type).toBe('image/webp')

    expect(calls[0].width).toBe(2560)
    expect(calls[0].height).toBe(1440)
    expect(calls[0].type).toBe('image/webp')
    expect(calls[0].quality).toBe(0.9)

    expect(Math.max(calls[1].width, calls[1].height)).toBe(3840)
    expect(calls[1].width).toBe(3840)
    expect(calls[1].height).toBe(2160)
    expect(calls[1].type).toBe('image/webp')
    expect(calls[1].quality).toBe(0.9)

    expect(Math.max(calls[2].width, calls[2].height)).toBe(3840)
    expect(calls[2].height).toBe(3840)
    expect(calls[2].width).toBe(1920)
    expect(calls[2].type).toBe('image/webp')
    expect(calls[2].quality).toBe(0.9)
  })

  it('작은 사진은 source와 display 모두 키우지 않고, WebP 변환 실패(PNG 폴백)는 오류를 던진다', async () => {
    const calls = []
    let returnType = 'image/webp'
    const origCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = origCreateElement(tag)
      if (tag === 'canvas') {
        el.getContext = vi.fn(() => ({ drawImage: vi.fn() }))
        el.toBlob = vi.fn((cb, type, quality) => {
          calls.push({ width: el.width, height: el.height, type, quality })
          cb(new Blob(['data'], { type: returnType }))
        })
      }
      return el
    })

    const small = { width: 1000, height: 800, close: vi.fn() }
    await renderSource(small)
    expect(calls[0].width).toBe(1000)
    expect(calls[0].height).toBe(800)

    returnType = 'image/png'
    await expect(renderCrop(small, { cx: 0.5, cy: 0.5, zoom: 1, aspect: 16 / 9 })).rejects.toMatchObject({
      name: 'BgImageError',
      code: 'encode',
    })
  })

  it('decodeFile은 EXIF 방향 옵션을 넘기고 실패 시 BgImageError를 던지며 withDecodedFile은 항상 close한다', async () => {
    const closeSpy = vi.fn()
    const fakeBitmap = { width: 1200, height: 900, close: closeSpy }
    const createImageBitmapMock = vi.fn(async () => fakeBitmap)
    vi.stubGlobal('createImageBitmap', createImageBitmapMock)

    const file = makeFile([0xff, 0xd8, 0xff], 'pic.jpg', 'image/jpeg')
    await expect(
      withDecodedFile(file, async (bmp) => {
        expect(bmp).toBe(fakeBitmap)
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')

    expect(createImageBitmapMock).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' })
    expect(closeSpy).toHaveBeenCalledTimes(1)

    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
      throw new Error('corrupt')
    }))
    await expect(decodeFile(file)).rejects.toBeInstanceOf(BgImageError)
    await expect(decodeFile(file)).rejects.toMatchObject({ code: 'decode' })
  })
})
