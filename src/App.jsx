import { useEffect, useRef, useState } from 'react'
import './App.scss'
import MainPage from './pages/MainPage';
import { Swiper, SwiperSlide} from 'swiper/react';
import 'swiper/css';
import 'swiper/css/pagination';
import { Mousewheel, Pagination } from 'swiper/modules';
import useSettingStore, {
  getCampusBgIndex,
  isMyBgValue,
  MY_BG_PREFIX,
} from './store/useSettingStore';
import IntroSelect from './pages/IntroSelect';
import { CAMPUS_DATA } from './constants/campusConfig';
import SubPage1 from './pages/SubPage1';
import track from './api/track';
import BackgroundModal from './components/BackgroundModal/BackgroundModal';
import { getDisplay } from './utils/bgPhotoStore';

function preloadImageUrl(url) {
  if (typeof Image === 'undefined') return Promise.resolve();
  const img = new Image();
  if (typeof img.decode !== 'function') {
    return Promise.resolve();
  }
  img.src = url;
  return img.decode();
}

function App() {

  const {
    selectedCampus,
    bgIndex,
    bgByCampus,
    setBgIndex,
    setBgPhoto,
    clearBgPhoto,
    resetCampus,
  } = useSettingStore()
  const [bgModalOn, setBgModalOn] = useState(false)
  const [bgRevision, setBgRevision] = useState(0)
  const [customBg, setCustomBg] = useState({
    id: null,
    revision: 0,
    url: null,
    lastBg: null,
    status: 'idle',
  })
  const sentOpenRef = useRef(false)

  // 로컬 스토리지에 저장된 레거시 데이터(객체)일 경우를 대비하여 campusKey를 안전하게 추출합니다.
  const campusKey = typeof selectedCampus === 'string' ? selectedCampus : (selectedCampus?.id || null);
  const currentConfig = campusKey ? CAMPUS_DATA[campusKey] : null;
  const rawCampusBg = campusKey && bgByCampus ? bgByCampus[campusKey] : undefined;
  const currentMyPhotoId = isMyBgValue(rawCampusBg) ? rawCampusBg.slice(MY_BG_PREFIX.length) : null;
  const currentBgIndex = currentConfig ? getCampusBgIndex({ bgByCampus, bgIndex }, campusKey) : 0;
  const defaultBgUrl = currentConfig ? currentConfig.background[currentBgIndex] : null;

  useEffect(() => {
    // 스토리지에서 불러온 캠퍼스 정보가 유효하지 않을 경우, 선택 화면으로 리셋합니다.
    if (selectedCampus && !currentConfig) {
      // console.warn('저장된 캠퍼스 정보가 유효하지 않아 초기화합니다.');
      resetCampus();
    }
  }, [selectedCampus, currentConfig, resetCampus]);

  // 새 탭 1회 = newtab_open 1회 (일일 활성 사용자·캠퍼스 비율 집계용)
  useEffect(() => {
    if (currentConfig && !sentOpenRef.current) {
      sentOpenRef.current = true;
      track('newtab_open', { campus: campusKey });
    }
  }, [currentConfig, campusKey]);

  // 현재 배경이 내 사진이면 display 하나만 읽고, decode 완료 후 교체한다. 이전 요청이 늦게 끝나도 최신 선택을 덮지 않는다
  useEffect(() => {
    let cancelled = false;
    if (!currentMyPhotoId) {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setCustomBg((prev) =>
            prev.id === null && prev.url === null && prev.lastBg === defaultBgUrl && prev.status === 'idle'
              ? prev
              : { id: null, revision: 0, url: null, lastBg: defaultBgUrl, status: 'idle' }
          );
        }
      });
      return () => {
        cancelled = true;
      };
    }

    getDisplay(currentMyPhotoId)
      .then(async (blob) => {
        if (cancelled) return;
        if (!blob) {
          setCustomBg({
            id: currentMyPhotoId,
            revision: bgRevision,
            url: null,
            lastBg: defaultBgUrl,
            status: 'fallback',
          });
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        try {
          await preloadImageUrl(objectUrl);
        } catch {
          URL.revokeObjectURL(objectUrl);
          if (!cancelled) {
            setCustomBg({
              id: currentMyPhotoId,
              revision: bgRevision,
              url: null,
              lastBg: defaultBgUrl,
              status: 'fallback',
            });
          }
          return;
        }
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setCustomBg({
          id: currentMyPhotoId,
          revision: bgRevision,
          url: objectUrl,
          lastBg: objectUrl,
          status: 'ready',
        });
      })
      .catch(() => {
        if (cancelled) return;
        setCustomBg({
          id: currentMyPhotoId,
          revision: bgRevision,
          url: null,
          lastBg: defaultBgUrl,
          status: 'fallback',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [currentMyPhotoId, bgRevision, defaultBgUrl]);

  // 화면에 쓰이는 object URL은 새 URL이 반영되거나 언마운트된 뒤에만 해제한다
  useEffect(() => {
    const url = customBg.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [customBg.url]);
  
  if (!currentConfig) {
    // 유효한 캠퍼스 정보가 없을 경우, 초기 선택 화면을 보여줍니다.
    return <IntroSelect />;
  }

  const backgrounds = currentConfig.background;
  let bgImage = defaultBgUrl;
  if (currentMyPhotoId) {
    if (customBg.id === currentMyPhotoId && customBg.status === 'ready' && customBg.url) {
      bgImage = customBg.url;
    } else if (customBg.id === currentMyPhotoId && customBg.status === 'fallback') {
      bgImage = defaultBgUrl;
    } else {
      // 이미 보이던 배경이 있으면 새 사진이 준비될 때까지 유지하고, 새 탭 첫 로딩일 때만 비워 둔다
      bgImage = customBg.url ?? customBg.lastBg ?? null;
    }
  }

  return (
    // 메인 배경 사진 설정
    <div className="app-container">
      <div
        className={bgImage ? 'main-background-image-container' : 'main-background-image-container is-loading'}
        style={bgImage ? { backgroundImage: `url("${bgImage}")` } : undefined}
      >
      </div>

      {/* Swiper.js 설정 */}
        <Swiper
        direction={'vertical'}      // 세로 방향
        slidesPerView={1}           // 한 번에 하나만 보여줌
        spaceBetween={0}            // 간격 없음
        mousewheel={{ forceToAxis: true }} // 마우스 휠로 넘기기 가능 (세로축만 반응)
        speed={500}                // 넘어가는 속도 (1초 동안 천천히)
        modules={[Mousewheel, Pagination]}
        className="mySwiper"
        style={{ height: '100%' }}  // 높이 꽉 채우기
        allowTouchMove={false} // 드래그 넘기기 비활성화
        observer={true} 
        observeParents={true}
        watchSlidesProgress={true} // 슬라이드 진행 상태 감시
        onSlideChange={(s) => { if (s.activeIndex === 1) track('subpage_view', { campus: campusKey }) }}
      >



    {/* 메인 페이지 섹션 */}
    <SwiperSlide>

      <section className="main-page-section">      
        <button
          className="bg-change-btn"
          aria-haspopup="dialog"
          aria-expanded={bgModalOn}
          onClick={() => setBgModalOn((on) => !on)}
        >
          배경변경
        </button>
        <MainPage/>
        {bgModalOn && (
          <BackgroundModal
            backgrounds={backgrounds}
            currentIndex={currentBgIndex}
            currentMyPhotoId={currentMyPhotoId}
            campusKey={campusKey}
            onSelect={(index) => {
              if (currentMyPhotoId !== null || index !== currentBgIndex) {
                setBgIndex(index);
                track('bg_change');
              }
            }}
            onSelectMyPhoto={(id, { isUpdate = false } = {}) => {
              const changed = currentMyPhotoId !== id;
              if (changed) {
                setBgPhoto(id);
                track('bg_change');
              }
              if (isUpdate) {
                setBgRevision((r) => r + 1);
              }
            }}
            onDeleteMyPhoto={(id) => {
              clearBgPhoto(id);
            }}
            onClose={() => setBgModalOn(false)}
          />
        )}
      </section>
    </SwiperSlide>

    {/* 서브 페이지 섹션 */}
    <SwiperSlide>
      <section className='sub-page-section'>
        <SubPage1/>
      </section>
    </SwiperSlide>
    </Swiper>

    </div>
  )
}

export default App
