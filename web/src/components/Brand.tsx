export function BrandMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2" y="8" width="2.2" height="2.2" fill="#efebe3" />
      <line x1="9.5" y1="1" x2="9.5" y2="6.5" stroke="#efebe3" strokeWidth="1.3" />
      <line x1="9.5" y1="11.5" x2="9.5" y2="17" stroke="#efebe3" strokeWidth="1.3" />
      <line x1="12" y1="9.1" x2="17" y2="9.1" stroke="#6fd3f2" strokeWidth="1.3" />
    </svg>
  );
}
