import { useRef } from 'react';

function PhotoGuide({ onFilePicked, disabled = false }) {
  const inputRef = useRef(null);

  const handleChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    onFilePicked?.(file);
  };

  return (
    <>
      <div className="bg-guide">
        <button
          type="button"
          className="bg-guide-pick"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          <i className="bi bi-plus-lg"></i>
          <span>사진 고르기</span>
        </button>
        <ul>
          <li>
            가로로 긴 사진이 잘 맞아요
            <span>가로 1920px 이상이면 선명해요</span>
          </li>
          <li>
            JPG, PNG, WebP
            <span>20MB 이하</span>
          </li>
          <li>
            이 컴퓨터에만 저장돼요
            <span>서버로 보내지 않아요</span>
          </li>
        </ul>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={handleChange}
      />
    </>
  );
}

export default PhotoGuide;
