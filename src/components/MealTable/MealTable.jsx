import useData from "../../api/request"
import './MealTable.scss'
import useStopSwiper from "../../hooks/useStopSwiper";
import useSettingStore from "../../store/useSettingStore";
import { isSameKstWeek } from "../../utils/mealWeek";

function formatMealPrice(price) {
    if (typeof price === 'number') {
        return Number.isFinite(price) && price !== 0 ? String(price) : '';
    }
    if (typeof price !== 'string') {
        return '';
    }
    const trimmed = price.trim();
    if (!trimmed || /^0+(?:,0+)*\s*원?$/.test(trimmed)) {
        return '';
    }
    return trimmed;
}

function getTodayFacultyMeals(facultyMeals, todayDay, isCurrentWeek) {
    if (!isCurrentWeek || todayDay < 1 || !Array.isArray(facultyMeals)) {
        return [];
    }

    return facultyMeals.reduce((acc, item) => {
        if (!item || typeof item !== 'object' || !Array.isArray(item.menus)) {
            return acc;
        }
        const menuForToday = item.menus[todayDay - 1];
        const name = typeof menuForToday?.name === 'string' ? menuForToday.name.trim() : '';
        if (!name) {
            return acc;
        }
        const time = typeof item.time === 'string' ? item.time.trim() : '';
        const price = formatMealPrice(menuForToday?.price);
        acc.push({
            label: time ? `교수회관 ${time}` : '교수회관',
            name,
            price,
        });
        return acc;
    }, []);
}

export default function MealTable({ mealOn }) {
    const { selectedCampus } = useSettingStore();
    const { data, isLoading, isFetching, dataUpdatedAt } = useData();
    const stopSwiperHandlers = useStopSwiper();
    
    const mealTableStyle = selectedCampus === "GLOBAL" ? { height: 'auto' } : {};

    const meals = Array.isArray(data?.meals) ? data.meals : [];
    const today = new Date()
    const todayDay = Number(today.getDay())
    const mealClass = mealOn ? "appear" : ""
    const isCurrentWeek = Boolean(data) && isSameKstWeek(dataUpdatedAt);
    const hasValidMeals = isCurrentWeek && meals.length > 0;
    const facultyMealsForToday = selectedCampus === "SEOUL"
        ? getTodayFacultyMeals(data?.faculty_meals, todayDay, isCurrentWeek)
        : [];
    const hasFacultyMeals = facultyMealsForToday.length > 0;
    const isMealEmpty = !hasValidMeals && !hasFacultyMeals;
    const isMealLoading = isLoading || isFetching;

    return(
        
        <div
            className={`mealtable-container ${mealClass}${hasFacultyMeals ? " has-faculty-meals" : ""}${isMealEmpty ? " meal-empty" : ""}`}
            {...stopSwiperHandlers}
            style={mealTableStyle}
        >
            <div className="mealtable-header">🍽️ 오늘의 학식</div>
            {hasValidMeals ? (
                meals.map((_, idx)=>{
                    return <MealData meals={meals} idx={idx} key={idx} todayDay={todayDay}/>
                })
            ) : (
                <div className="card-status-message" role="status">
                    {isMealLoading
                        ? "학식 정보를 불러오는 중입니다."
                        : "이번 주 학식 정보를 불러오지 못했습니다."}
                </div>
            )}
            {facultyMealsForToday.map((item, idx) => (
                <div className="meal-datas" key={`faculty-${idx}`}>
                    <div className="meal-time">⦁ {item.label}</div>
                    <div className="meal-menu">
                        {item.name}
                        {item.price && <span> ({item.price})</span>}
                    </div>
                </div>
            ))}
        </div>
    )
}

function MealData({ meals, idx, todayDay }) {
    // 옵셔널 체이닝(?.)을 사용하여 안전하게 오늘의 메뉴 정보에 접근합니다.
    const menuForToday = meals[idx]?.menus?.[todayDay - 1];

    // 메뉴가 없으면 "운영 정보 없음"을, 가격이 없거나 0이면 빈 문자열을 할당합니다.
    const todayMenu = menuForToday?.name || "운영 정보 없음";
    const todayPrice = formatMealPrice(menuForToday?.price);

    return(
    <>
        <div className="meal-datas">
            <div className="meal-time">⦁ {meals[idx].time}</div>
            <div className="meal-menu">
                {todayMenu}
                {/* 가격 정보가 있을 때만 괄호와 함께 표시합니다. */}
                {todayPrice && <span> ({todayPrice})</span>}
            </div>
        </div>
        
    </>
    )
}