import type { ReactNode } from 'react';

/** 状态栏图标:负责「这是哪一项」,颜色随 .sb-item 走(正常 muted,异常才变黄 / 红)。线宽与侧栏图标一致 */
const PATHS = {
  mem: (
    <>
      <rect x="3" y="7" width="18" height="10" rx="1.5" />
      <path d="M8 10.5v3M12 10.5v3M16 10.5v3M6 17v2.5M10 17v2.5M14 17v2.5M18 17v2.5" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <rect x="10" y="10" width="4" height="4" />
      <path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" />
    </>
  ),
  term: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 9.5l3 2.5-3 2.5M12.5 15H17" />
    </>
  ),
  review: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8.5 12.2l2.5 2.5 4.8-5.2" />
    </>
  ),
  login: (
    <>
      <circle cx="8" cy="15.5" r="4.5" />
      <path d="M11.3 12.2L20 3.5M16 7.5l3 3" />
    </>
  ),
  daemon: (
    <>
      <rect x="4" y="4" width="16" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="16" height="6.5" rx="1.5" />
      <path d="M7.5 7.25h.01M7.5 16.75h.01" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export function SbIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="sb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
