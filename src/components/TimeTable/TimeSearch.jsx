import { useRef, useState } from 'react';
import './TimeSearch.scss';
import useStopSwiper from '../../hooks/useStopSwiper';
import { deptSeoul, deptGlobal, liberalSeoul, liberalGlobal
    , basicSeoul, basicGlobal
 } from './deptCode';
import axios from 'axios';
import useSettingStore from '../../store/useSettingStore';
import { parseTimeData } from '../../utils/timeParser';
import { getDefaultTerm, getYearList } from '../../utils/term';
import { useTimeTableDepts, resolveAreaDeptList } from '../../api/timeTableDepts';
import track from '../../api/track';

const CAMPUS_LIST = ['서울', '글로벌'];
const SEMESTER_LIST = ['1학기', '여름학기', '2학기', '겨울학기'];
const AREA_LIST = ['전공', '교양', '기초'];

const DEPT_LIST_MAP = {
    '전공': { '서울': deptSeoul, '글로벌': deptGlobal },
    '교양': { '서울': liberalSeoul, '글로벌': liberalGlobal },
    '기초': { '서울': basicSeoul, '글로벌': basicGlobal },
};

const SEMESTER_CODE_MAP = {
    '1학기': '1',
    '여름학기': '2',
    '2학기': '3',
    '겨울학기': '4',
};

const CAMPUS_CODE_MAP = {
    '서울': 'H1',
    '글로벌': 'H2',
};

const AREA_CODE_MAP = {
    '전공': '1',
    '교양': '2',
    '기초': '3',
};

function getDeptList(area, campus) {
    return DEPT_LIST_MAP[area]?.[campus] ?? deptSeoul;
}

export default function TimeSearch() {
    const stopSwiperHandlers = useStopSwiper();
    const { inCartCourse, selectedCampus } = useSettingStore();
    const initialCampus = selectedCampus === 'GLOBAL' ? '글로벌' : '서울';

    const [yearList] = useState(() => getYearList());
    const [defaultTerm] = useState(() => getDefaultTerm());

    const [isYearOpen, setIsYearOpen] = useState(false);
    const [isCampusOpen, setIsCampusOpen] = useState(false); 
    const [isSemesterOpen, setIsSemesterOpen] = useState(false);
    const [isAreaOpen, setIsAreaOpen] = useState(false);
    const [isDeptOpen, setIsDeptOpen] = useState(false);
    const [isDetailOpen, setIsDetailOpen] = useState(false)

    const [year, setYear] = useState(defaultTerm.year);
    const [campus, setCampus] = useState(initialCampus);
    const [semester, setSemester] = useState(defaultTerm.semester)
    const [area, setArea] = useState('전공')
    const [selectedDeptCode, setSelectedDeptCode] = useState(null)
    const [course, setCourse] = useState('')
    const [professor, setProfessor] = useState('')

    const [loadedLssn, setLoadedLssn] = useState([])
    const [loading, setLoading] = useState(false);
    const [loadFail, setLoadFail] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const [searchedTerm, setSearchedTerm] = useState({ year: '', semester: '' });

    const [chosenCourse, setChosenCourse] = useState({})
    const latestRequestIdRef = useRef(0);

    const semesterCode = SEMESTER_CODE_MAP[semester] ?? '';
    const campusCode = CAMPUS_CODE_MAP[campus] ?? '';
    const areaCode = AREA_CODE_MAP[area] ?? '';

    const { data: serverDeptsData } = useTimeTableDepts({
        year,
        semester: semesterCode,
        campus: campusCode,
    });

    const fallbackDeptList = getDeptList(area, campus);
    const deptList = resolveAreaDeptList(serverDeptsData, area, fallbackDeptList);
    const matchedDept =
        (selectedDeptCode !== null
            ? deptList.find(deptObj => deptObj.code === selectedDeptCode)
            : null) ?? deptList[0];
    const selectedDeptName = matchedDept.name;

    const params = {
        year: String(year),
        semester: semesterCode,
        campus: campusCode,
        dept_code: String(matchedDept.code),
        keyword: course,
        gubun: areaCode,
        professor: professor,
        days: {},
        times: {},
    };

    async function getLssnList(searchParams) {
        const requestId = ++latestRequestIdRef.current;
        setLoading(true);
        setLoadFail(false);
        try {
            const response = await axios.post('https://hufs-clock-api.vercel.app/api/timetable', searchParams);
            if (requestId !== latestRequestIdRef.current) return;
            const courses = Array.isArray(response.data) ? response.data : [];
            setLoadedLssn(courses);
            setSearchedTerm({ year: searchParams.year, semester: searchParams.semester });
            setHasSearched(true);
            setLoadFail(false);
        } catch {
            if (requestId !== latestRequestIdRef.current) return;
            alert('데이터 불러오기 실패ㅜㅜ')
            setLoadFail(true);
        } finally {
            if (requestId === latestRequestIdRef.current) {
                setLoading(false);
            }
        }
    }

    return (
        <>
        <div className="search-main-container">
            <div className="search-header">
                <span className='search-header-text'>시간표 검색</span>    
            <div className='search-option-container'>
            
                <div className='input-year'
                onClick={()=>{setIsYearOpen(!isYearOpen)}}>
                    <span>{year}년</span>

                    {isYearOpen && <ul className='input-year-options' {...stopSwiperHandlers}>
                    {yearList.map((year, idx)=>{
                        return(
                            <li value={year} key={idx}
                            onClick={()=>{setYear(year)}}
                            >{year}년<div></div></li>
                        )
                    })}
                </ul>}
                </div>

                <div onClick={()=>{setIsCampusOpen(!isCampusOpen)}}
                className='input-campus'>
                    <span>{campus}</span>
                {isCampusOpen && <ul className='input-campus-options'>
                {CAMPUS_LIST.map((campusOption, idx)=>{
                    return (
                        <li value={campusOption} key={idx}
                        onClick={()=>{
                            if (campusOption !== campus) {
                                setCampus(campusOption);
                                setSelectedDeptCode(null);
                            }
                        }}>{campusOption}<div></div></li>
                    )
                })}
                </ul>}
                </div>

                <div onClick={()=>{setIsSemesterOpen(!isSemesterOpen)}}
                className='input-semester'>
                    <span>{semester}</span>
                {isSemesterOpen && <ul className='input-semester-options'>
                {SEMESTER_LIST.map((semesterOption, idx)=>{
                    return (
                        <li value={semesterOption} key={idx}
                        onClick={()=>{setSemester(semesterOption)
                        }}>
                            {semesterOption}
                        </li>
                    )
                })}
                </ul>}
                </div>


                <div onClick={()=>{setIsAreaOpen(!isAreaOpen)}}
                className='input-area'>
                    <span>{area}</span>
                {isAreaOpen && <ul className='input-area-options'>
                {AREA_LIST.map((areaOption, idx)=>{
                    return (
                        <li value={areaOption} key={idx}
                        onClick={()=>{
                            if (areaOption !== area) {
                                setArea(areaOption);
                                setSelectedDeptCode(null);
                            }
                        }}>
                            {areaOption}
                        </li>
                    )
                })}
                </ul>}
                </div>

                <div onClick={()=>{setIsDeptOpen(!isDeptOpen)}}
                className='input-dept'>
                    <span title={selectedDeptName}>{selectedDeptName}</span>
                {isDeptOpen && <ul className='input-dept-options' {...stopSwiperHandlers}>
                {deptList.map((deptOption, idx)=>{
                    return (
                        <li value={deptOption.name} key={`${deptOption.code}-${idx}`}
                        title={deptOption.name}
                        onClick={()=>{setSelectedDeptCode(deptOption.code)
                        }}>
                            {deptOption.name}
                        </li>
                    )
                })}
                </ul>}
                </div>

                <form className='search-container'>
                <span>
                <input className='course-name-search' placeholder='교과목명' 
                type="text" onChange={(e)=>{setCourse(e.target.value)}} />

                <input className='professor-name-search' placeholder='담당교수' 
                type="text" onChange={(e)=>{setProfessor(e.target.value)}} />
                </span>

                <button onClick={(e)=>{getLssnList(params)
                    track('timetable_search')
                    e.preventDefault()
                    setIsDetailOpen(false);
                }}
                className='search-btn'>검색</button>
                
                </form>
            </div>
            </div>
            <div className='course-list-container'>
                <ul {...stopSwiperHandlers}>
                {loading ? <span className='course-loading'>로딩 중...</span> :
                hasSearched && !loadFail && loadedLssn.length === 0 ? <span className='course-empty'>검색 결과가 없어요</span> :
                loadedLssn.map((data, idx)=>{
                    const isInCart = inCartCourse.some(c=>c.c_id == data.c_id);

                    return <li key={data.c_id ?? idx} onClick={()=>{setChosenCourse(data)
                        setIsDetailOpen(true);
                    }}
                    className='course-list'>
                        <span style={{width : '100%', display : 'block', whiteSpace : 'nowrap', 
                            overflowX : 'hidden', textOverflow : 'ellipsis'}}>
                            {data.c_name}
                            <br/>
                        <span style={{fontSize : '12px', width : '100%', textAlign : 'left'
                            , display : 'block', paddingLeft : '1px'}}>
                            {data?.professor && `${data.professor}`}
                            {data?.grade && ` / ${data.grade}학년`}
                            {data?.area && ` / ${data.area}`}
                            {data.credit && ` / ${data.credit}학점`}
                            <br></br>
                            {data?.time && `${data.time}`}{data?.c_id && ` / ${data.c_id}`}</span>
                        </span>
                        {isInCart && <span className='check-box'>✔</span>}
                    </li>
                })}
                </ul>
            </div>
            <DetailCourse chosenCourse ={chosenCourse} searchedTerm={searchedTerm} isDetailOpen={isDetailOpen} setIsDetailOpen={setIsDetailOpen}/>
        </div>
        </>
    )
}

function DetailCourse({ chosenCourse, searchedTerm, isDetailOpen, setIsDetailOpen }) {
    const { inCartCourse, setInCartCourse, removeInCartCourse } = useSettingStore()

    // 시간 충돌 확인 함수
    const checkTimeConflict = (newCourse) => {
        const newSlots = parseTimeData(newCourse.time);
        if (!newSlots) return false;

        // 단일/복수 모두 배열로 변환
        const newSlotsArray = Array.isArray(newSlots) ? newSlots : [newSlots];

        // 기존 강의들과 비교
        for (const existingCourse of inCartCourse) {
            const existingSlots = parseTimeData(existingCourse.time);
            if (!existingSlots) continue;

            const existingSlotsArray = Array.isArray(existingSlots) ? existingSlots : [existingSlots];

            // 새 강의의 모든 시간대와 기존 강의의 모든 시간대를 비교
            for (const newSlot of newSlotsArray) {
                for (const existingSlot of existingSlotsArray) {
                    // 같은 요일이고 시간이 겹치면
                    if (newSlot.dayIndex === existingSlot.dayIndex) {
                        // 시간 겹침 판정: start1 < end2 && start2 < end1
                        if (newSlot.startHour < existingSlot.endHour && existingSlot.startHour < newSlot.endHour) {
                            return true; // 시간 충돌
                        }
                    }
                }
            }
        }

        return false; // 시간 충돌 없음
    };

    if (isDetailOpen) {

    return(
        <>
        <div className='detail-course-container'>
            <div style={{fontSize : '20px', marginBottom : '5px',
                height : '50px'
            }}>{chosenCourse?.c_name}</div>
        <div className='detail-course-white-box'>

            <div>학년: <span>{chosenCourse.grade}학년</span></div>
            <div>담당교수: <span>{chosenCourse?.professor}</span></div>
            <div>이수구분: <span>{chosenCourse?.area}</span></div>
            <div>학점: <span>{chosenCourse?.credit}학점</span></div>
            <div>시간: <span>{chosenCourse.time}</span></div>
            <div>신청/제한인원: <span>{chosenCourse.capacity}</span></div>
            <div style={{marginBottom : '15px'}}>학수번호: <span>{chosenCourse.c_id}</span></div>
            <div>비고: <span>{chosenCourse.note}</span></div>

            <div className='detail-course-btn-container'>
                <button onClick={()=>{
                    window.open(`https://wis.hufs.ac.kr/src08/jsp/lecture/syllabus.jsp?mode=print&ledg_year=${searchedTerm.year}&ledg_sessn=${searchedTerm.semester}&org_sect=A&lssn_cd=${chosenCourse.c_id}`); track('syllabus_open')}}
                    id='detail-course-btn-plan'>강의계획서</button>
                <button className='detail-course-btn-submit'
                onClick={()=>{
                    const isDuplicated = inCartCourse.some(c=>c.c_id == chosenCourse.c_id);
                    
                    if (isDuplicated) {
                        removeInCartCourse(chosenCourse.c_id);
                        track('course_remove');
                        setIsDetailOpen(false);
                    } else {
                        // 시간 충돌 확인
                        if (checkTimeConflict(chosenCourse)) {
                            alert('⚠️ 이미 추가된 강의와 시간이 겹칩니다!');
                            return;
                        }
                        
                        setInCartCourse(chosenCourse);
                        track('course_add');
                    }
                }}
                >{inCartCourse.some(c=>c.c_id == chosenCourse.c_id) ? '제거' : '신청'}</button>
                <button className='detail-course-btn-quit'
                onClick={()=>{setIsDetailOpen(false)}}>닫기</button>
            </div>
        </div>
        </div>
        </>
        )
    }
    else {
        return (
            <>
            </>
        )
    }
}