import { useQuery } from '@tanstack/react-query';
import axios from 'axios';

export const TIMETABLE_DEPTS_API = 'https://hufs-clock-api.vercel.app/api/timetable/depts';

const ALL_OPTION_CODES = new Set(['3%', '7%']);

const AREA_TO_SERVER_KEY = {
  '전공': 'major',
  '교양': 'liberal',
  '기초': 'basic',
};

function isValidDeptItem(item) {
  return (
    item !== null &&
    typeof item === 'object' &&
    typeof item.name === 'string' &&
    item.name.trim().length > 0 &&
    typeof item.code === 'string' &&
    item.code.trim().length > 0
  );
}

// 서버에서 받은 단일 영역 목록이 유효하면 정제된 서버 목록을 반환하고, 아니면 내장 목록으로 폴백한다.
export function resolveDeptList(serverAreaList, fallbackList) {
  if (!Array.isArray(serverAreaList)) {
    return fallbackList;
  }

  const validItems = serverAreaList.filter(isValidDeptItem);
  const nonAllCount = validItems.filter((item) => !ALL_OPTION_CODES.has(item.code)).length;

  if (nonAllCount >= 1) {
    return validItems;
  }

  return fallbackList;
}

// 서버 응답 객체에서 특정 영역('전공' | '교양' | '기초')의 목록을 독립적으로 판정한다.
export function resolveAreaDeptList(serverData, area, fallbackList) {
  const serverKey = AREA_TO_SERVER_KEY[area];
  const serverAreaList =
    serverData && typeof serverData === 'object' && !Array.isArray(serverData) && serverKey
      ? serverData[serverKey]
      : undefined;

  return resolveDeptList(serverAreaList, fallbackList);
}

export async function fetchTimeTableDepts({ year, semester, campus }) {
  // CDN 캐시 키 일관성을 위해 항상 year, semester, campus 순서로만 전송한다.
  const url = `${TIMETABLE_DEPTS_API}?year=${encodeURIComponent(year)}&semester=${encodeURIComponent(semester)}&campus=${encodeURIComponent(campus)}`;
  const res = await axios.get(url);
  return res.data;
}

export function useTimeTableDepts({ year, semester, campus }) {
  const yearStr = String(year ?? '');

  return useQuery({
    queryKey: ['timeTableDepts', yearStr, semester, campus],
    queryFn: () => fetchTimeTableDepts({ year: yearStr, semester, campus }),
    staleTime: 1000 * 60 * 60, // 1시간
    retry: 1,
    enabled: Boolean(yearStr && semester && campus),
  });
}
