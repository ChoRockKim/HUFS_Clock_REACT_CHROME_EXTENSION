export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const DEFAULT_ASPECT = 16 / 9;
export const DEFAULT_MAX_OUTPUT_WIDTH = 2560;

function isFinitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function computeNormalizedSize(zoom, aspect, imgW, imgH) {
  const imgAspect = imgW / imgH;
  const baseW = imgAspect >= aspect ? imgH * aspect : imgW;
  const baseH = imgAspect >= aspect ? imgH : imgW / aspect;
  return {
    normW: Math.min(1, baseW / zoom / imgW),
    normH: Math.min(1, baseH / zoom / imgH),
  };
}

/**
 * 자른 위치({ cx, cy, zoom, aspect })를 원본 이미지 밖에 빈 영역이 생기지 않게 보정한다.
 * 숫자가 아닌 값은 가운데(0.5)·zoom 1로 되돌린다.
 */
export function clampCrop(crop, imgW, imgH) {
  const aspect = isFinitePositive(crop?.aspect) ? crop.aspect : DEFAULT_ASPECT;
  const zoom = clamp(isFiniteNumber(crop?.zoom) ? crop.zoom : MIN_ZOOM, MIN_ZOOM, MAX_ZOOM);
  const rawCx = isFiniteNumber(crop?.cx) ? crop.cx : 0.5;
  const rawCy = isFiniteNumber(crop?.cy) ? crop.cy : 0.5;

  if (!isFinitePositive(imgW) || !isFinitePositive(imgH)) {
    return {
      cx: clamp(rawCx, 0, 1),
      cy: clamp(rawCy, 0, 1),
      zoom,
      aspect,
    };
  }

  const { normW, normH } = computeNormalizedSize(zoom, aspect, imgW, imgH);
  const halfW = normW / 2;
  const halfH = normH / 2;

  return {
    cx: clamp(rawCx, halfW, 1 - halfW),
    cy: clamp(rawCy, halfH, 1 - halfH),
    zoom,
    aspect,
  };
}

/**
 * 비율 기반 crop 값을 원본 이미지의 픽셀 좌표 { sx, sy, sw, sh }로 변환한다.
 */
export function cropToRect(crop, imgW, imgH) {
  if (!isFinitePositive(imgW) || !isFinitePositive(imgH)) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }

  const clamped = clampCrop(crop, imgW, imgH);
  const { normW, normH } = computeNormalizedSize(clamped.zoom, clamped.aspect, imgW, imgH);
  const sw = Math.min(imgW, normW * imgW);
  const sh = Math.min(imgH, normH * imgH);
  const sx = clamp(clamped.cx * imgW - sw / 2, 0, Math.max(0, imgW - sw));
  const sy = clamp(clamped.cy * imgH - sh / 2, 0, Math.max(0, imgH - sh));

  return { sx, sy, sw, sh };
}

/**
 * 출력 이미지 크기를 계산한다. 가로 최대 maxW를 넘지 않으며 원본 조각보다 크게 늘리지 않는다.
 */
export function outputSize(rect, aspect, maxW = DEFAULT_MAX_OUTPUT_WIDTH) {
  if (!rect || !isFinitePositive(rect.sw) || !isFinitePositive(rect.sh)) {
    return { width: 1, height: 1 };
  }

  const safeAspect = isFinitePositive(aspect) ? aspect : rect.sw / rect.sh;
  const safeMaxW = isFinitePositive(maxW) ? maxW : DEFAULT_MAX_OUTPUT_WIDTH;

  const maxWBySource = Math.min(safeMaxW, rect.sw, rect.sh * safeAspect);
  const width = Math.max(1, Math.min(Math.floor(safeMaxW), Math.floor(rect.sw + 1e-9), Math.round(maxWBySource)));
  const maxH = Math.max(1, Math.floor(rect.sh + 1e-9));
  const height = Math.max(1, Math.min(maxH, Math.round(width / safeAspect)));

  return { width, height };
}

/**
 * 자른 조각의 가로가 화면 가로(devicePixelRatio 미적용)보다 작으면 true.
 */
export function isLowRes(rect, screenW) {
  if (!rect || !isFinitePositive(rect.sw) || !isFinitePositive(screenW)) {
    return false;
  }
  return rect.sw < screenW;
}

/**
 * 화면(frameW × frameH)에서 이미지를 (dx, dy) 픽셀 끌었을 때의 새 crop을 계산한다.
 */
export function panCrop(crop, dx, dy, frameW, frameH, imgW, imgH) {
  const clamped = clampCrop(crop, imgW, imgH);
  if (
    !isFinitePositive(frameW) ||
    !isFinitePositive(frameH) ||
    !isFinitePositive(imgW) ||
    !isFinitePositive(imgH) ||
    !isFiniteNumber(dx) ||
    !isFiniteNumber(dy)
  ) {
    return clamped;
  }

  const { normW, normH } = computeNormalizedSize(clamped.zoom, clamped.aspect, imgW, imgH);
  return clampCrop(
    {
      ...clamped,
      cx: clamped.cx - (dx / frameW) * normW,
      cy: clamped.cy - (dy / frameH) * normH,
    },
    imgW,
    imgH
  );
}

/**
 * 틀 내부의 기준점 anchor({ x, y }, 각 0~1, 기본 가운데)를 고정한 채 zoom을 변경한다.
 */
export function zoomCrop(crop, nextZoom, imgW, imgH, anchor = { x: 0.5, y: 0.5 }) {
  const clamped = clampCrop(crop, imgW, imgH);
  const targetZoom = clamp(isFiniteNumber(nextZoom) ? nextZoom : clamped.zoom, MIN_ZOOM, MAX_ZOOM);

  if (!isFinitePositive(imgW) || !isFinitePositive(imgH)) {
    return clampCrop({ ...clamped, zoom: targetZoom }, imgW, imgH);
  }

  const ax = clamp(isFiniteNumber(anchor?.x) ? anchor.x : 0.5, 0, 1);
  const ay = clamp(isFiniteNumber(anchor?.y) ? anchor.y : 0.5, 0, 1);

  const before = computeNormalizedSize(clamped.zoom, clamped.aspect, imgW, imgH);
  const after = computeNormalizedSize(targetZoom, clamped.aspect, imgW, imgH);

  const cx = clamped.cx + (ax - 0.5) * (before.normW - after.normW);
  const cy = clamped.cy + (ay - 0.5) * (before.normH - after.normH);

  return clampCrop({ ...clamped, cx, cy, zoom: targetZoom }, imgW, imgH);
}
