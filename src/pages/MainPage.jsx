import Noticetable from "../components/NoticeTables/NoticeTable";
import CurrentTime from "../components/CurrentTime/CurrentTime";
import LeftTime from "../components/LeftTime/LeftTime";
import MealTable from "../components/MealTable/MealTable";
import "./MainPage.scss";
import { useState } from "react";
import SettingPopUp from "../components/SettingPopUp/SettingPopUp";
import TodaySentence from "../components/TodaySentence/TodaySentence";
import LinkButtons from "../components/LinkButtons/LinkButtons";
import useAppNotice from "../hooks/useAppNotice";
import track from "../api/track";

function MainPage() {
  let [mealOn, setMealOn] = useState(false);
  let [settingOn, setSettingOn] = useState(false);
  const { hasUnread, showLatestNotice } = useAppNotice();

  return (
    <div id="main-page-root">
      <TodaySentence />
      <Noticetable />
      <CurrentTime />
      <LeftTime />
      <LinkButtons />
      <div className="show-notice-wrap">
        <button
          onClick={() => {
            showLatestNotice();
            track('dev_notice_open');
          }}
          className="show-notice-btn"
          aria-label={hasUnread ? "개발자 공지, 새 공지 있음" : undefined}
        >
          개발자 공지
        </button>
        {hasUnread && <span className="notice-unread-badge" aria-hidden="true" />}
      </div>
      <button
        onClick={() => {
          if (!mealOn) track('meal_open');
          setMealOn(!mealOn);
        }}
        className="show-meal-btn"
      >
        🍽️ 학식 보기
      </button>
      <MealTable mealOn={mealOn} />
      <button
        onClick={() => {
          if (!settingOn) track('setting_open');
          setSettingOn(!settingOn);
        }}
        className="setting-btn"
      >
        설정
      </button>
      <SettingPopUp settingOn={settingOn} />
      <span className="scroll-down">
        ▼ 아래로 스크롤하면 위젯을 사용할 수 있어요 ▼
      </span>
    </div>
  );
}

export default MainPage;
