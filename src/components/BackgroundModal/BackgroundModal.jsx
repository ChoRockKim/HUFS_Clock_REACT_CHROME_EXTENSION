import { useEffect } from 'react';
import { useSwiper } from 'swiper/react';
import useStopSwiper from '../../hooks/useStopSwiper';
import './BackgroundModal.scss';

function BackgroundModal({ backgrounds, currentIndex, myPhotos = [], onSelect, onClose }) {
  const swiper = useSwiper();
  const stopSwiperHandler = useStopSwiper();

  useEffect(() => {
    return () => {
      if (swiper?.mousewheel) {
        swiper.mousewheel.enable();
      }
    };
  }, [swiper]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="bg-modal" role="dialog" aria-label="배경 선택" {...stopSwiperHandler}>
      <div className="bg-modal-header">
        <span>배경 선택</span>
        <button type="button" className="bg-modal-close" aria-label="닫기" onClick={onClose}>
          <i className="bi bi-x-lg"></i>
        </button>
      </div>
      <div className="bg-modal-list">
        {backgrounds.map((src, index) => {
          const isSelected = index === currentIndex;
          return (
            <div key={index} className={isSelected ? 'bg-tile selected' : 'bg-tile'}>
              <button
                type="button"
                className="bg-tile-select"
                aria-label={`기본 사진 ${index + 1}`}
                aria-pressed={isSelected}
                style={{ backgroundImage: `url("${src}")` }}
                onClick={() => onSelect?.(index)}
              />
              {isSelected && (
                <span className="bg-tile-check" aria-hidden="true">
                  <i className="bi bi-check-lg"></i>
                </span>
              )}
            </div>
          );
        })}
        {myPhotos.map((src, index) => (
          <div key={`my-${index}`} className="bg-tile">
            <button
              type="button"
              className="bg-tile-select"
              aria-label={`내 사진 ${index + 1}`}
              aria-pressed={false}
              style={{ backgroundImage: `url("${src}")` }}
            />
            <button
              type="button"
              className="bg-tile-delete"
              aria-label={`내 사진 ${index + 1} 삭제`}
            >
              <i className="bi bi-trash3-fill"></i>
            </button>
          </div>
        ))}
        <button type="button" className="bg-tile-add">
          <i className="bi bi-plus-lg"></i>
          <span>사진 올리기</span>
        </button>
      </div>
    </div>
  );
}

export default BackgroundModal;
