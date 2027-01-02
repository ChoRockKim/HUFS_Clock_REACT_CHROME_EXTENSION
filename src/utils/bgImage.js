import { cropToRect, outputSize, DEFAULT_MAX_OUTPUT_WIDTH } from './bgCrop';

export const MAX_FILE_SIZE = 20 * 1024 * 1024;
export const MAX_SOURCE_LONG_EDGE = 3840;
export const WEBP_MIME = 'image/webp';
export const WEBP_QUALITY = 0.9;

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

export class BgImageError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'BgImageError';
    this.code = code;
  }
}

function readAscii(bytes, start, length) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

async function readLeadingBytes(blob, length = 32) {
  const slice = blob.slice(0, Math.min(blob.size, length));
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer());
  }
  return new Uint8Array(
    await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(slice);
    })
  );
}

function isJpeg(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isPng(bytes) {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isWebp(bytes) {
  return (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  );
}

function isHeicBytes(bytes) {
  if (bytes.length < 12 || readAscii(bytes, 4, 4) !== 'ftyp') {
    return false;
  }
  const majorBrand = readAscii(bytes, 8, 4).toLowerCase();
  if (HEIC_BRANDS.has(majorBrand)) {
    return true;
  }
  for (let offset = 16; offset + 4 <= bytes.length; offset += 4) {
    if (HEIC_BRANDS.has(readAscii(bytes, offset, 4).toLowerCase())) {
      return true;
    }
  }
  return false;
}

function hasHeicHint(file) {
  const mime = typeof file?.type === 'string' ? file.type.toLowerCase() : '';
  if (mime === 'image/heic' || mime === 'image/heif') return true;
  const name = typeof file?.name === 'string' ? file.name.toLowerCase() : '';
  return name.endsWith('.heic') || name.endsWith('.heif');
}

/**
 * 업로드 파일이 JPG·PNG·WebP이고 20MB 이하인지 앞 바이트로 검사한다.
 * @returns {Promise<{ ok: true } | { ok: false, reason: 'empty' | 'size' | 'heic' | 'type' }>}
 */
export async function validateFile(file) {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, reason: 'empty' };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { ok: false, reason: 'size' };
  }

  let bytes;
  try {
    bytes = await readLeadingBytes(file, 32);
  } catch {
    return { ok: false, reason: 'type' };
  }

  if (isJpeg(bytes) || isPng(bytes) || isWebp(bytes)) {
    return { ok: true };
  }
  if (isHeicBytes(bytes) || hasHeicHint(file)) {
    return { ok: false, reason: 'heic' };
  }
  return { ok: false, reason: 'type' };
}

/**
 * 파일을 EXIF 방향을 반영한 ImageBitmap으로 디코딩한다.
 * 호출자가 사용을 마친 뒤 bitmap.close()를 호출해야 한다.
 */
export async function decodeFile(file) {
  if (!file || typeof createImageBitmap !== 'function') {
    throw new BgImageError('decode', '이미지를 읽을 수 없습니다.');
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (err) {
    throw new BgImageError('decode', '이미지를 열 수 없습니다.', { cause: err });
  }

  if (!bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) {
    bitmap?.close?.();
    throw new BgImageError('decode', '유효한 이미지가 아닙니다.');
  }

  return bitmap;
}

function createCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  throw new BgImageError('encode', '캔버스를 생성할 수 없습니다.');
}

async function encodeWebp(canvas, quality = WEBP_QUALITY) {
  let blob;
  try {
    if (typeof canvas.convertToBlob === 'function') {
      blob = await canvas.convertToBlob({ type: WEBP_MIME, quality });
    } else if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve) => {
        canvas.toBlob(resolve, WEBP_MIME, quality);
      });
    } else {
      throw new BgImageError('encode', '이미지 변환을 지원하지 않습니다.');
    }
  } catch (err) {
    if (err instanceof BgImageError) throw err;
    throw new BgImageError('encode', 'WebP 변환 중 오류가 발생했습니다.', { cause: err });
  }

  if (!blob || blob.type !== WEBP_MIME) {
    throw new BgImageError('encode', 'WebP 형식으로 변환하지 못했습니다.');
  }
  return blob;
}

/**
 * 비트맵에서 자른 영역을 WebP(품질 0.9, 가로 최대 2560, 확대 없음) Blob으로 만든다.
 */
export async function renderCrop(bitmap, crop) {
  if (!bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) {
    throw new BgImageError('decode', '유효한 이미지가 아닙니다.');
  }

  const rect = cropToRect(crop, bitmap.width, bitmap.height);
  const { width, height } = outputSize(rect, crop?.aspect, DEFAULT_MAX_OUTPUT_WIDTH);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new BgImageError('encode', '2D 컨텍스트를 열 수 없습니다.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);

  return encodeWebp(canvas, WEBP_QUALITY);
}

/**
 * 비트맵의 긴 쪽을 최대 3840으로 줄여 WebP(품질 0.9) Blob으로 만든다. 작으면 키우지 않는다.
 */
export async function renderSource(bitmap) {
  if (!bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) {
    throw new BgImageError('decode', '유효한 이미지가 아닙니다.');
  }

  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = longEdge > MAX_SOURCE_LONG_EDGE ? MAX_SOURCE_LONG_EDGE / longEdge : 1;
  const width = Math.max(1, Math.min(MAX_SOURCE_LONG_EDGE, Math.round(bitmap.width * scale)));
  const height = Math.max(1, Math.min(MAX_SOURCE_LONG_EDGE, Math.round(bitmap.height * scale)));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new BgImageError('encode', '2D 컨텍스트를 열 수 없습니다.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);

  return encodeWebp(canvas, WEBP_QUALITY);
}

/**
 * 파일을 디코딩해 작업한 뒤 예외 여부와 무관하게 비트맵을 반드시 close한다.
 */
export async function withDecodedFile(file, fn) {
  const bitmap = await decodeFile(file);
  try {
    return await fn(bitmap);
  } finally {
    bitmap.close?.();
  }
}
