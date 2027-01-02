import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  MIN_ZOOM,
  MAX_ZOOM,
  clampCrop,
  cropToRect,
  panCrop,
  zoomCrop,
  isLowRes,
} from '../../utils/bgCrop';

function getFallbackViewSize() {
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 900;
  return {
    width: 670,
    height: Math.min(350, Math.max(120, vh - 250)),
  };
}

function PhotoCropper({
  previewUrl,
  imgW,
  imgH,
  initialCrop,
  aspect,
  isSaving = false,
  onCancel,
  onSave,
}) {
  const viewRef = useRef(null);
  const dragRef = useRef(null);
  const layoutRef = useRef({ frameW: 560, frameH: 350, frameLeft: 55, frameTop: 0 });

  const [crop, setCrop] = useState(() =>
    clampCrop(initialCrop ? { ...initialCrop, aspect } : { cx: 0.5, cy: 0.5, zoom: 1, aspect }, imgW, imgH)
  );
  const [isDragging, setIsDragging] = useState(false);
  const [viewSize, setViewSize] = useState(getFallbackViewSize);

  useLayoutEffect(() => {
    const el = viewRef.current;
    if (!el) return undefined;

    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setViewSize({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const viewW = viewSize.width;
  const viewH = viewSize.height;
  const frameW = Math.min(viewW, viewH * aspect);
  const frameH = frameW / aspect;
  const frameLeft = (viewW - frameW) / 2;
  const frameTop = (viewH - frameH) / 2;

  useEffect(() => {
    layoutRef.current = { frameW, frameH, frameLeft, frameTop };
  }, [frameW, frameH, frameLeft, frameTop]);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return undefined;

    const handleWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const { frameW: fw, frameH: fh, frameLeft: fl, frameTop: ft } = layoutRef.current;
      const box = el.getBoundingClientRect();
      const ax = fw > 0 ? Math.min(1, Math.max(0, (e.clientX - box.left - fl) / fw)) : 0.5;
      const ay = fh > 0 ? Math.min(1, Math.max(0, (e.clientY - box.top - ft) / fh)) : 0.5;

      setCrop((prev) => {
        const nextZoom = prev.zoom * Math.exp(-e.deltaY * 0.0015);
        return zoomCrop(prev, nextZoom, imgW, imgH, { x: ax, y: ay });
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [imgW, imgH]);

  const rect = cropToRect(crop, imgW, imgH);
  const scale = rect.sw > 0 ? frameW / rect.sw : 1;
  const photoStyle = {
    width: `${imgW * scale}px`,
    height: `${imgH * scale}px`,
    left: `${frameLeft - rect.sx * scale}px`,
    top: `${frameTop - rect.sy * scale}px`,
  };
  const frameStyle = {
    width: `${frameW}px`,
    height: `${frameH}px`,
    left: `${frameLeft}px`,
    top: `${frameTop}px`,
  };

  const screenW = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1440;
  const lowRes = isLowRes(rect, screenW);
  const isPortrait = imgH > imgW;

  const handlePointerDown = (e) => {
    if (isSaving) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    const { frameW: fw, frameH: fh } = layoutRef.current;
    setCrop((prev) => panCrop(prev, dx, dy, fw, fh, imgW, imgH));
  };

  const handlePointerEnd = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleZoomRange = (e) => {
    const nextZoom = Number(e.target.value);
    setCrop((prev) => zoomCrop(prev, nextZoom, imgW, imgH, { x: 0.5, y: 0.5 }));
  };

  return (
    <>
      <div
        ref={viewRef}
        className={isDragging ? 'bg-crop-view is-dragging' : 'bg-crop-view'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <img className="bg-crop-photo" src={previewUrl} alt="" draggable={false} style={photoStyle} />
        <div className="bg-crop-frame" style={frameStyle} />
      </div>

      <p className={lowRes ? 'bg-crop-hint is-warning' : 'bg-crop-hint'} aria-live="polite">
        {lowRes ? (
          <>
            <i className="bi bi-exclamation-triangle" aria-hidden="true"></i>
            사진이 작아서 흐리게 보일 수 있어요
          </>
        ) : isPortrait ? (
          '세로 사진은 위아래가 잘려요. 끌어서 맞추세요'
        ) : (
          '끌어서 옮기고, 휠로 크기를 조절하세요'
        )}
      </p>

      <div className="bg-crop-controls">
        <div className="bg-crop-zoom">
          <i className="bi bi-dash-lg" aria-hidden="true"></i>
          <input
            type="range"
            aria-label="사진 크기"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            disabled={isSaving}
            onChange={handleZoomRange}
          />
          <i className="bi bi-plus-lg" aria-hidden="true"></i>
        </div>
        <button type="button" className="bg-crop-btn" disabled={isSaving} onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className="bg-crop-btn"
          disabled={isSaving}
          onClick={() => onSave?.(crop)}
        >
          {isSaving ? '저장 중' : '저장'}
        </button>
      </div>
    </>
  );
}

export default PhotoCropper;
