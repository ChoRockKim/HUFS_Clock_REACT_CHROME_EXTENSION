// 1~6월: 올해 1학기 / 7~11월: 올해 2학기 / 12월: 내년 1학기
export function getDefaultTerm(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month === 12) return { year: year + 1, semester: '1학기' };
  if (month >= 7) return { year, semester: '2학기' };
  return { year, semester: '1학기' };
}

// 내년부터 과거 5년까지 7개: 2026년이면 2027, 2026, ... 2021
export function getYearList(now = new Date()) {
  const latest = now.getFullYear() + 1;
  return Array.from({ length: 7 }, (_, i) => latest - i);
}
