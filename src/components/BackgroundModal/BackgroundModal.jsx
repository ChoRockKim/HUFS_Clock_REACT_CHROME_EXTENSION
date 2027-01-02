import { useCallback, useEffect, useRef, useState } from 'react';
import { useSwiper } from 'swiper/react';
import Swal from 'sweetalert2';
import useStopSwiper from '../../hooks/useStopSwiper';
import {
  listPhotos,
  getDisplay,
  getSource,
  addPhoto,
  updateCrop,
  deletePhoto,
  MAX_PHOTOS,
} from '../../utils/bgPhotoStore';
import { validateFile, decodeFile, renderCrop, renderSource } from '../../utils/bgImage';
import { DEFAULT_ASPECT } from '../../utils/bgCrop';
import PhotoGuide from './PhotoGuide';
import PhotoCropper from './PhotoCropper';
import './BackgroundModal.scss';

const STEP_TITLE = {
  list: '배경 선택',
  guide: '사진 올리기',
  crop: '사진 맞추기',
};

const showWarningToast = (message) =>
  Swal.fire({
    toast: true,
    position: 'top',
    icon: 'warning',
    title: message,
    showConfirmButton: false,
    timer: 3000,
    timerProgressBar: true,
    customClass: { popup: 'glass-toast', title: 'glass-toast-title' },
    showClass: { popup: 'glass-toast-show' },
    hideClass: { popup: 'glass-toast-hide' },
  });

function getWindowAspect() {
  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    return window.innerWidth / window.innerHeight;
  }
  return DEFAULT_ASPECT;
}

function revokeUrls(urls) {
  for (const url of urls) {
    if (url) URL.revokeObjectURL(url);
  }
}

function BackgroundModal({
  backgrounds,
  currentIndex,
  currentMyPhotoId = null,
  campusKey = null,
  myPhotos: externalMyPhotos,
  onSelect,
  onSelectMyPhoto,
  onDeleteMyPhoto,
  onClose,
}) {
  const swiper = useSwiper();
  const stopSwiperHandler = useStopSwiper();

  const isControlledPhotos = Array.isArray(externalMyPhotos);
  const [step, setStep] = useState('list');
  const [storedPhotos, setStoredPhotos] = useState([]); // [{ id, crop, createdAt, url }]
  const [photosLoaded, setPhotosLoaded] = useState(isControlledPhotos);
  const [dbUnavailable, setDbUnavailable] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [cropSession, setCropSession] = useState(null);
  // cropSession: { mode: 'new'|'edit', photoId?, bitmap, previewUrl, imgW, imgH, initialCrop, aspect }

  const mountedRef = useRef(true);
  const campusRef = useRef(campusKey);
  const loadSeqRef = useRef(0);
  const selectSeqRef = useRef(0);
  const decodeSeqRef = useRef(0);
  const savingRef = useRef(false);
  const isConfirmOpenRef = useRef(false);
  const cropSessionRef = useRef(null);

  useEffect(() => {
    campusRef.current = campusKey;
  }, [campusKey]);

  const disposeCropSession = useCallback((session) => {
    if (!session) return;
    session.bitmap?.close?.();
    if (session.previewUrl) URL.revokeObjectURL(session.previewUrl);
  }, []);

  const clearCropSession = useCallback(() => {
    const current = cropSessionRef.current;
    cropSessionRef.current = null;
    setCropSession(null);
    if (current) disposeCropSession(current);
  }, [disposeCropSession]);

  // 목록 썸네일 object URL은 새 목록이 DOM에 반영된 뒤에만 해제한다
  useEffect(() => {
    const urls = storedPhotos.map((p) => p.url);
    return () => revokeUrls(urls);
  }, [storedPhotos]);

  // 언마운트 시 Swiper 휠 복구
  useEffect(() => {
    return () => {
      if (swiper?.mousewheel) {
        swiper.mousewheel.enable();
      }
    };
  }, [swiper]);

  // 모달 언마운트 시 리소스 정리 (저장 중이면 save finally에서 bitmap 정리)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!savingRef.current && cropSessionRef.current) {
        disposeCropSession(cropSessionRef.current);
        cropSessionRef.current = null;
      }
    };
  }, [disposeCropSession]);

  const loadStoredPhotos = useCallback(async () => {
    if (isControlledPhotos) return;
    const seq = ++loadSeqRef.current;
    try {
      const metas = await listPhotos();
      if (!mountedRef.current || seq !== loadSeqRef.current) return;

      const entries = await Promise.all(
        metas.map(async (meta) => {
          const blob = await getDisplay(meta.id);
          if (!blob) return null;
          return { ...meta, url: URL.createObjectURL(blob) };
        })
      );

      if (!mountedRef.current || seq !== loadSeqRef.current) {
        revokeUrls(entries.filter(Boolean).map((e) => e.url));
        return;
      }

      setStoredPhotos(entries.filter(Boolean));
      setDbUnavailable(false);
      setPhotosLoaded(true);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (err?.code === 'unavailable') {
        setDbUnavailable(true);
      }
      setStoredPhotos([]);
      setPhotosLoaded(true);
    }
  }, [isControlledPhotos]);

  useEffect(() => {
    if (isControlledPhotos) return undefined;
    const id = Promise.resolve().then(() => loadStoredPhotos());
    void id;
    return () => {
      loadSeqRef.current += 1;
    };
  }, [isControlledPhotos, loadStoredPhotos]);

  const handleBackToList = useCallback(() => {
    if (savingRef.current) return;
    decodeSeqRef.current += 1;
    setIsDecoding(false);
    clearCropSession();
    setStep('list');
  }, [clearCropSession]);

  const handleHeaderClose = useCallback(() => {
    if (savingRef.current) return;
    if (step === 'list') {
      onClose?.();
    } else {
      handleBackToList();
    }
  }, [step, onClose, handleBackToList]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (e.defaultPrevented || isConfirmOpenRef.current) return;
      if (savingRef.current) return;
      if (step === 'list') {
        onClose?.();
      } else {
        handleBackToList();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [step, onClose, handleBackToList]);

  const handleSelectMyPhoto = async (photoId) => {
    if (isControlledPhotos) return;
    const seq = ++selectSeqRef.current;
    try {
      const blob = await getDisplay(photoId);
      if (!mountedRef.current || seq !== selectSeqRef.current) return;
      if (!blob) {
        showWarningToast('사진을 열 수 없어요.');
        await loadStoredPhotos();
        return;
      }
      onSelectMyPhoto?.(photoId);
    } catch {
      if (!mountedRef.current || seq !== selectSeqRef.current) return;
      showWarningToast('사진을 열 수 없어요.');
      await loadStoredPhotos();
    }
  };

  const handleOpenRecrop = async (photo) => {
    if (isControlledPhotos || savingRef.current) return;
    const seq = ++decodeSeqRef.current;
    setIsDecoding(true);
    try {
      const sourceBlob = await getSource(photo.id);
      if (!mountedRef.current || seq !== decodeSeqRef.current) return;
      if (!sourceBlob) {
        showWarningToast('사진을 열 수 없어요.');
        await loadStoredPhotos();
        return;
      }

      let bitmap;
      try {
        bitmap = await decodeFile(sourceBlob);
      } catch {
        if (!mountedRef.current || seq !== decodeSeqRef.current) return;
        showWarningToast('사진을 열 수 없어요.');
        return;
      }

      if (!mountedRef.current || seq !== decodeSeqRef.current) {
        bitmap.close?.();
        return;
      }

      const previewUrl = URL.createObjectURL(sourceBlob);
      const nextSession = {
        mode: 'edit',
        photoId: photo.id,
        bitmap,
        previewUrl,
        imgW: bitmap.width,
        imgH: bitmap.height,
        initialCrop: photo.crop,
        aspect: getWindowAspect(),
      };
      if (cropSessionRef.current) disposeCropSession(cropSessionRef.current);
      cropSessionRef.current = nextSession;
      setCropSession(nextSession);
      setStep('crop');
    } catch {
      if (!mountedRef.current || seq !== decodeSeqRef.current) return;
      showWarningToast('사진을 열 수 없어요.');
      await loadStoredPhotos();
    } finally {
      if (mountedRef.current && seq === decodeSeqRef.current) {
        setIsDecoding(false);
      }
    }
  };

  const handleDeletePhoto = async (photoId) => {
    if (isControlledPhotos || savingRef.current || isConfirmOpenRef.current) return;
    const isCurrentBg = photoId === currentMyPhotoId;
    isConfirmOpenRef.current = true;
    let result;
    try {
      result = await Swal.fire({
        title: '사진을 삭제할까요?',
        text: isCurrentBg
          ? '지금 쓰는 배경이에요.\n삭제하면 기본 사진으로 바뀌어요.'
          : '삭제하면 되돌릴 수 없어요.',
        showCancelButton: true,
        confirmButtonText: '삭제',
        cancelButtonText: '취소',
        heightAuto: false,
        scrollbarPadding: false,
        returnFocus: false,
        buttonsStyling: false,
        customClass: {
          popup: 'winter-popup',
          title: 'winter-title',
          htmlContainer: 'winter-content bg-confirm-content',
          actions: 'winter-actions',
          confirmButton: 'winter-confirm-btn',
          cancelButton: 'winter-cancel-btn',
        },
        showClass: {
          popup: 'animate__animated animate__fadeIn animate__faster',
        },
        hideClass: {
          popup: 'animate__animated animate__fadeOut animate__faster',
        },
      });
    } finally {
      setTimeout(() => {
        isConfirmOpenRef.current = false;
      }, 0);
    }

    if (!result?.isConfirmed) return;

    try {
      await deletePhoto(photoId);
      onDeleteMyPhoto?.(photoId);
      if (mountedRef.current) {
        await loadStoredPhotos();
      }
    } catch {
      showWarningToast('사진을 삭제하지 못했어요.');
    }
  };

  const handleOpenGuide = () => {
    if (isControlledPhotos || !photosLoaded) return;
    if (dbUnavailable) {
      showWarningToast('이 브라우저에서는 사진을 저장할 수 없어요.');
      return;
    }
    setStep('guide');
  };

  const handleFilePicked = async (file) => {
    const seq = ++decodeSeqRef.current;
    setIsDecoding(true);
    try {
      const check = await validateFile(file);
      if (!mountedRef.current || seq !== decodeSeqRef.current) return;

      if (!check.ok) {
        if (check.reason === 'size') {
          showWarningToast('20MB 이하 사진만 올릴 수 있어요.');
        } else if (check.reason === 'heic' || check.reason === 'type') {
          showWarningToast('JPG, PNG, WebP 사진만 올릴 수 있어요.');
        } else {
          showWarningToast('사진을 열 수 없어요.');
        }
        return;
      }

      let bitmap;
      try {
        bitmap = await decodeFile(file);
      } catch {
        if (!mountedRef.current || seq !== decodeSeqRef.current) return;
        showWarningToast('사진을 열 수 없어요.');
        return;
      }

      if (!mountedRef.current || seq !== decodeSeqRef.current) {
        bitmap.close?.();
        return;
      }

      const previewUrl = URL.createObjectURL(file);
      const nextSession = {
        mode: 'new',
        bitmap,
        previewUrl,
        imgW: bitmap.width,
        imgH: bitmap.height,
        initialCrop: null,
        aspect: getWindowAspect(),
      };
      if (cropSessionRef.current) disposeCropSession(cropSessionRef.current);
      cropSessionRef.current = nextSession;
      setCropSession(nextSession);
      setStep('crop');
    } finally {
      if (mountedRef.current && seq === decodeSeqRef.current) {
        setIsDecoding(false);
      }
    }
  };

  const handleSaveCrop = async (finalCrop) => {
    const session = cropSessionRef.current;
    if (!session || savingRef.current) return;

    savingRef.current = true;
    setIsSaving(true);
    const startedCampus = campusRef.current;

    try {
      let savedId;
      let isUpdate = false;

      if (session.mode === 'edit') {
        isUpdate = true;
        const display = await renderCrop(session.bitmap, finalCrop);
        await updateCrop(session.photoId, { display, crop: finalCrop });
        savedId = session.photoId;
      } else {
        const [display, source] = await Promise.all([
          renderCrop(session.bitmap, finalCrop),
          renderSource(session.bitmap),
        ]);
        const meta = await addPhoto({ display, source, crop: finalCrop });
        savedId = meta.id;
      }

      savingRef.current = false;
      // 저장 완료 시 모달이 이미 닫혔거나 캠퍼스가 바뀌었으면 저장은 끝내되 배경은 바꾸지 않는다
      if (!mountedRef.current) {
        disposeCropSession(session);
        cropSessionRef.current = null;
        return;
      }

      setIsSaving(false);
      clearCropSession();
      setStep('list');

      if (campusRef.current === startedCampus) {
        onSelectMyPhoto?.(savedId, { isUpdate });
      }
      await loadStoredPhotos();
    } catch (err) {
      savingRef.current = false;
      if (!mountedRef.current) {
        disposeCropSession(session);
        cropSessionRef.current = null;
        return;
      }

      setIsSaving(false);
      if (err?.code === 'limit') {
        showWarningToast('내 사진은 5장까지 올릴 수 있어요.');
      } else if (err?.code === 'quota') {
        showWarningToast('저장 공간이 부족해요.');
      } else if (err?.code === 'not_found') {
        showWarningToast('사진을 열 수 없어요.');
        clearCropSession();
        setStep('list');
        await loadStoredPhotos();
      } else {
        showWarningToast('사진을 저장하지 못했어요.');
      }
    }
  };

  const displayedMyPhotos = isControlledPhotos
    ? externalMyPhotos.map((src, index) => ({ id: `ext-${index}`, url: src, crop: null }))
    : storedPhotos;

  const isFull = !isControlledPhotos && photosLoaded && displayedMyPhotos.length >= MAX_PHOTOS;
  const headerTitle = STEP_TITLE[step];

  return (
    <div className="bg-modal" role="dialog" aria-label={headerTitle} {...stopSwiperHandler}>
      <div className="bg-modal-header">
        <span>{headerTitle}</span>
        <button
          type="button"
          className="bg-modal-close"
          aria-label="닫기"
          disabled={isSaving}
          onClick={handleHeaderClose}
        >
          <i className="bi bi-x-lg"></i>
        </button>
      </div>

      {step === 'list' && (
        <div className="bg-modal-list">
          {backgrounds.map((src, index) => {
            const isSelected = !currentMyPhotoId && index === currentIndex;
            return (
              <div key={index} className={isSelected ? 'bg-tile selected' : 'bg-tile'}>
                <button
                  type="button"
                  className="bg-tile-select"
                  aria-label={`기본 사진 ${index + 1}`}
                  aria-pressed={isSelected}
                  style={{ backgroundImage: `url("${src}")` }}
                  onClick={() => {
                    selectSeqRef.current += 1;
                    onSelect?.(index);
                  }}
                />
                {isSelected && (
                  <span className="bg-tile-check" aria-hidden="true">
                    <i className="bi bi-check-lg"></i>
                  </span>
                )}
              </div>
            );
          })}

          {displayedMyPhotos.map((photo, index) => {
            const isSelected = !isControlledPhotos && photo.id === currentMyPhotoId;
            return (
              <div key={photo.id} className={isSelected ? 'bg-tile selected' : 'bg-tile'}>
                <button
                  type="button"
                  className="bg-tile-select"
                  aria-label={`내 사진 ${index + 1}`}
                  aria-pressed={isSelected}
                  style={{ backgroundImage: `url("${photo.url}")` }}
                  onClick={isControlledPhotos ? undefined : () => handleSelectMyPhoto(photo.id)}
                />
                {isSelected && (
                  <span className="bg-tile-check" aria-hidden="true">
                    <i className="bi bi-check-lg"></i>
                  </span>
                )}
                <button
                  type="button"
                  className="bg-tile-crop"
                  aria-label={`내 사진 ${index + 1} 위치 맞추기`}
                  disabled={isDecoding}
                  onClick={isControlledPhotos ? undefined : () => handleOpenRecrop(photo)}
                >
                  <i className="bi bi-crop"></i>
                </button>
                <button
                  type="button"
                  className="bg-tile-delete"
                  aria-label={`내 사진 ${index + 1} 삭제`}
                  onClick={isControlledPhotos ? undefined : () => handleDeletePhoto(photo.id)}
                >
                  <i className="bi bi-trash3-fill"></i>
                </button>
              </div>
            );
          })}

          {isFull ? (
            <div className="bg-tile-full">
              <span>
                내 사진은
                <br />
                5장까지 올릴 수 있어요
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="bg-tile-add"
              disabled={!photosLoaded}
              onClick={isControlledPhotos ? undefined : handleOpenGuide}
            >
              <i className="bi bi-plus-lg"></i>
              <span>사진 올리기</span>
            </button>
          )}
        </div>
      )}

      {step === 'guide' && <PhotoGuide onFilePicked={handleFilePicked} disabled={isDecoding} />}

      {step === 'crop' && cropSession && (
        <PhotoCropper
          key={cropSession.previewUrl}
          previewUrl={cropSession.previewUrl}
          imgW={cropSession.imgW}
          imgH={cropSession.imgH}
          initialCrop={cropSession.initialCrop}
          aspect={cropSession.aspect}
          isSaving={isSaving}
          onCancel={handleBackToList}
          onSave={handleSaveCrop}
        />
      )}
    </div>
  );
}

export default BackgroundModal;
