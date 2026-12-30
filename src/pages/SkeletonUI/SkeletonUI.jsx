import './SkeletonUI.scss';

const SKELETON_ROWS = Array.from({ length: 24 }, (_, idx) => idx);

export default function SkeletonUI() {
  return (
    <div className="Notice-table-container-skeleton">
      <div className="skeleton skeleton-header"></div>
      <div className="skeleton-list">
        {SKELETON_ROWS.map((idx) => (
          <div key={idx} className="skeleton skeleton-row"></div>
        ))}
      </div>
    </div>
  );
}
