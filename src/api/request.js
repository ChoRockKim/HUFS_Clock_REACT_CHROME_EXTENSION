import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import useSettingStore from '../store/useSettingStore';
import { saveScheduleCache } from '../utils/scheduleCache';

// 데이터를 가져오는 함수
export const fetchSchoolData = async (campus) => {
    let API_ENDPOINT = 'https://hufs-clock-api.vercel.app/api/data';
    if (campus === 'SEOUL') {
        // console.log('캠퍼스 확인: 서울');
        API_ENDPOINT = 'https://hufs-clock-api.vercel.app/api/data';
    } else if (campus === 'GLOBAL') {
        // console.log('캠퍼스 확인: 글로벌');
        API_ENDPOINT = 'https://hufs-clock-api.vercel.app/api/global/data';
    }
    const res = await axios.get(API_ENDPOINT);
    saveScheduleCache(res.data?.schedule);
    return res.data;
};

// 리액트 쿼리 반환 커스텀 훅
export default function useData() {
    const { selectedCampus } = useSettingStore();

    return useQuery({
        // selectedCampus가 바뀔 때마다 쿼리를 새로 실행하기 위해 queryKey에 포함
        queryKey: ['schoolData', selectedCampus], 
        // queryFn에 화살표 함수를 사용해 selectedCampus를 fetchSchoolData에 전달
        queryFn: () => fetchSchoolData(selectedCampus),
        staleTime: 1000 * 60 * 30, // 30분간 캐시 유지
        enabled: !!selectedCampus, // selectedCampus 값이 있을 때만 쿼리 실행
    });
}
