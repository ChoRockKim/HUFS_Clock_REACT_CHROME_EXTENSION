const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const MS_PER_DAY = 24 * 60 * 60 * 1000

// 한국 시간(UTC+9) 기준 일요일 0시 0분 0초를 주 시작으로 계산한다.
// 실행 환경의 로컬 시간대와 무관하게 항상 한국 시간 기준으로 동작한다.
export function getKstWeekStart(timestamp) {
  const kst = new Date(timestamp + KST_OFFSET_MS)
  const kstMidnightUtc = Date.UTC(
    kst.getUTCFullYear(),
    kst.getUTCMonth(),
    kst.getUTCDate(),
  )
  return kstMidnightUtc - kst.getUTCDay() * MS_PER_DAY
}

export function isSameKstWeek(dataUpdatedAt, now = Date.now()) {
  if (!Number.isFinite(dataUpdatedAt) || dataUpdatedAt <= 0 || !Number.isFinite(now)) {
    return false
  }
  return getKstWeekStart(dataUpdatedAt) === getKstWeekStart(now)
}
