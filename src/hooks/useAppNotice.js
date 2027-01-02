import Swal from 'sweetalert2';
import useAppNotices from '../api/appNotices';
import useSettingStore from '../store/useSettingStore';

export const APP_NOTICE_TOAST_CLASS = 'app-notice-toast';
const HIDE_TOAST_CLASS = 'glass-toast-hide';

function isAppNoticeToastOpen() {
  if (!Swal.isVisible()) return false;
  const popup = Swal.getPopup();
  return Boolean(
    popup &&
      popup.classList.contains(APP_NOTICE_TOAST_CLASS) &&
      !popup.classList.contains(HIDE_TOAST_CLASS),
  );
}

function fireNoticeToast(message) {
  Swal.fire({
    toast: true,
    position: 'top',
    title: `📢 ${message}`,
    showConfirmButton: false,
    showCloseButton: true,
    timer: 60000,
    timerProgressBar: true,
    customClass: {
      popup: `glass-toast ${APP_NOTICE_TOAST_CLASS}`,
      title: 'glass-toast-title',
    },
    showClass: { popup: 'glass-toast-show' },
    hideClass: { popup: HIDE_TOAST_CLASS },
  });
}

// 안 읽음 판단을 한 곳에서 관리한다 (배지 표시와 읽음 저장 조건이 항상 일치하도록)
export function hasUnreadNotice(notices, lastSeenNoticeId, hasHydrated) {
  return Boolean(
    hasHydrated &&
      Array.isArray(notices) &&
      notices.length > 0 &&
      notices[0].id > (lastSeenNoticeId ?? 0),
  );
}

export default function useAppNotice() {
  const { data: notices } = useAppNotices();
  const lastSeenNoticeId = useSettingStore((s) => s.lastSeenNoticeId);
  const hasHydrated = useSettingStore((s) => s.hasHydrated);

  const hasUnread = hasUnreadNotice(notices, lastSeenNoticeId, hasHydrated);

  // 토스트가 이미 열려 있으면 닫고(false), 아니면 열어서(true) 호출 측이 열림 통계만 보내게 한다
  const toggleLatestNotice = () => {
    if (isAppNoticeToastOpen()) {
      Swal.close();
      return false;
    }

    if (!Array.isArray(notices) || notices.length === 0) {
      fireNoticeToast('등록된 공지사항이 없습니다.');
      return true;
    }

    const latest = notices[0];
    fireNoticeToast(latest.message);

    const {
      lastSeenNoticeId: currentLastSeenId,
      hasHydrated: currentHasHydrated,
      setLastSeenNoticeId,
    } = useSettingStore.getState();

    if (hasUnreadNotice(notices, currentLastSeenId, currentHasHydrated)) {
      setLastSeenNoticeId(latest.id);
    }
    return true;
  };

  return { hasUnread, toggleLatestNotice };
}
