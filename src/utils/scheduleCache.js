export const SCHEDULE_CACHE_KEY = 'hufs-clock-schedule-cache'

const MONTH_DAY_PATTERN = /^\d{2}\.\d{2}$/
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

export function isValidMonthDay(value) {
  if (typeof value !== 'string' || !MONTH_DAY_PATTERN.test(value)) {
    return false
  }
  const [month, day] = value.split('.').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  // 윤년(2024)을 기준으로 유효한 월/일인지 확인 (예: 02.30, 04.31 차단)
  const check = new Date(Date.UTC(2024, month - 1, day))
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day
}

export function isValidSchedule(schedule) {
  if (!schedule || typeof schedule !== 'object') {
    return false
  }
  return isValidMonthDay(schedule.first_start) && isValidMonthDay(schedule.first_end)
}

function sanitizeSchedule(schedule) {
  if (!isValidSchedule(schedule)) {
    return null
  }
  const clean = {
    first_start: schedule.first_start,
    first_end: schedule.first_end,
  }
  if (isValidMonthDay(schedule.second_start) && isValidMonthDay(schedule.second_end)) {
    clean.second_start = schedule.second_start
    clean.second_end = schedule.second_end
  }
  return clean
}

// 한국 시간(UTC+9) 기준 학년도: 3월 1일 ~ 다음 해 2월 말일
export function getKstAcademicYear(timestamp) {
  if (!Number.isFinite(timestamp)) {
    return null
  }
  const kst = new Date(timestamp + KST_OFFSET_MS)
  const year = kst.getUTCFullYear()
  const month = kst.getUTCMonth() + 1
  return month >= 3 ? year : year - 1
}

export function isSameAcademicYear(savedAt, now = Date.now()) {
  const savedYear = getKstAcademicYear(savedAt)
  const currentYear = getKstAcademicYear(now)
  return savedYear !== null && currentYear !== null && savedYear === currentYear
}

export function saveScheduleCache(schedule, now = Date.now()) {
  const clean = sanitizeSchedule(schedule)
  if (!clean) {
    return false
  }
  try {
    window.localStorage.setItem(
      SCHEDULE_CACHE_KEY,
      JSON.stringify({ schedule: clean, savedAt: now }),
    )
    return true
  } catch {
    return false
  }
}

export function loadScheduleCache(now = Date.now()) {
  try {
    const raw = window.localStorage.getItem(SCHEDULE_CACHE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    if (!isSameAcademicYear(parsed.savedAt, now)) {
      return null
    }
    return sanitizeSchedule(parsed.schedule)
  } catch {
    return null
  }
}
