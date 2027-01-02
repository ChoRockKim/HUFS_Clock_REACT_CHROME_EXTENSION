import { useEffect, useRef, useState } from "react";
import "./SettingPopUp.scss";
import useStopSwiper from "../../hooks/useStopSwiper";
import useSettingStore from "../../store/useSettingStore";
import Swal from "sweetalert2";
import track from "../../api/track";

const errorToast = (message) =>
  Swal.fire({
    toast: true,
    position: "top",
    icon: "warning",
    title: message,
    showConfirmButton: false,
    timer: 3000,
    timerProgressBar: true,
    customClass: { popup: "glass-toast", title: "glass-toast-title" },
    showClass: { popup: "glass-toast-show" },
    hideClass: { popup: "glass-toast-hide" },
  });

export default function SettingPopUp({ settingOn }) {
  let [name, setName] = useState("");
  let [enrollNum, setEnrollNum] = useState("21");
  const [isOpen, setIsOpen] = useState(false);
  const toggleDropDown = () => {
    setIsOpen(!isOpen);
  };
  const { setNameCash, setYearCash, setCampus, customBookmarkCount, increaseBookmark, decreaseBookmark } = useSettingStore();
  let curOpen = useRef(null);
  let [completeEffect, setCompleteEffect] = useState("");
  const stopSwiperHandler = useStopSwiper();
  const numList = [19, 20, 21, 22, 23, 24, 25, 26, 27];
  const settingClass = settingOn ? "appear" : "";

  useEffect(() => {
    const handleWindowClick = (e) => {
      if (curOpen.current && !curOpen.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      window.addEventListener("click", handleWindowClick);
    }
    return () => {
      window.removeEventListener("click", handleWindowClick);
    };
  }, [isOpen]);

  return (
    <>
      <div
        className={`setting-container ${settingClass}`}
        {...stopSwiperHandler}
      >
        <div className="setting-header">설정</div>
        <div className="setting-please">이름/학번을 입력해주세요</div>
        <form action="#" style={{ display: "flex" }}>
          <input
            type="text"
            id="input-name"
            value={name}
            placeholder="이름"
            onInput={(e) => {
              setName(e.target.value);
            }}
          />
          <div
            name="enroll"
            id="input-number"
            ref={curOpen}
            onClick={toggleDropDown}
          >
            <span>{enrollNum}학번</span>
            {isOpen && (
              <ul className="input-number-options" {...stopSwiperHandler}>
                {numList.map((num, idx) => {
                  return (
                    <li
                      onClick={(e) => {
                        setEnrollNum(e.target.value);
                      }}
                      value={num}
                      key={num}
                    >
                      {num}학번
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <button
            type="submit"
            onClick={(e) => {
              e.preventDefault();
              if (name == "") {
                errorToast("이름을 입력해주세요");
                return;
              }
              if (name.length > 10) {
                errorToast("이름이 너무 길어요!");
                setName("");
                return;
              }
              setNameCash(name);
              setYearCash(enrollNum);
              setName("");
              setCompleteEffect("animation");
              setTimeout(() => {
                setCompleteEffect("");
              }, 2000);
            }}
            className="setting-save-btn"
          >
            저장
            <div className={`complete-popup ${completeEffect}`}>성공!</div>
          </button>
        </form>
        <div className="setting-bookmark-container">
          <span>북마크 수</span>
          <div className="bookmark-count-control">
            <button className="bookmark-count-btn" onClick={() => { decreaseBookmark(); track('bookmark_count_change', { count: customBookmarkCount - 2 }); }}
              disabled={customBookmarkCount <= 4}>−</button>
            <span className="bookmark-count-num">{customBookmarkCount}개</span>
            <button className="bookmark-count-btn" onClick={() => { increaseBookmark(); track('bookmark_count_change', { count: customBookmarkCount + 2 }); }}
              disabled={customBookmarkCount >= 8}>+</button>
          </div>
        </div>
        <div className="setting-campus-container">
          <div className="setting-campus">캠퍼스 선택</div>
          <button
            className="campus-choose-btn"
            onClick={() => { setCampus("SEOUL"); track("campus_change", { campus: "SEOUL" }); }}
          >
            서울캠퍼스
          </button>
          <button
            className="campus-choose-btn"
            onClick={() => { setCampus("GLOBAL"); track("campus_change", { campus: "GLOBAL" }); }}
          >
            글로벌캠퍼스
          </button>
        </div>
      </div>
    </>
  );
}
