/* 글리프(▦ ✎ ₩)는 글꼴마다 모양과 크기가 달라 줄이 안 맞는다.
   선 아이콘으로 둔다. erp.html 의 ICON 과 같은 그림이다. */

const paths: Record<string, React.ReactNode> = {
  dash: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </>
  ),
  docs: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </>
  ),
  acct: (
    <>
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
      <path d="M2.5 10h19" />
      <path d="M6.5 14.5h4" />
    </>
  ),
  settle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 8.5l3.5 5 3.5-5" />
      <path d="M8.6 12.6h6.8M8.6 15h6.8" />
    </>
  ),
  report: (
    <>
      <path d="M3 20.5h18" />
      <rect x="4.5" y="11" width="3.6" height="6.5" rx="1" />
      <rect x="10.2" y="6.5" width="3.6" height="11" rx="1" />
      <rect x="15.9" y="9" width="3.6" height="8.5" rx="1" />
    </>
  ),
  roles: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.4 19.2a5.8 5.8 0 0 1 11.2 0" />
      <path d="M16.5 6.4a3 3 0 0 1 0 5.9" />
      <path d="M18 19.2a5.3 5.3 0 0 0-1.7-3.9" />
    </>
  ),
  conf: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.6v2.2M12 19.2v2.2M21.4 12h-2.2M4.8 12H2.6M18.6 5.4l-1.6 1.6M7 17l-1.6 1.6M18.6 18.6L17 17M7 7L5.4 5.4" />
    </>
  ),
  clip: (
    <path d="M20.4 11.1 11.2 20.3a5 5 0 0 1-7.1-7.1l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7l-9.2 9.2a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5" />
  ),
  bell: (
    <>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.2 7.5-2.2 7.5h16.4S18 14.5 18 8.5" />
      <path d="M13.7 20a2 2 0 0 1-3.4 0" />
    </>
  ),
}

export function Icon({ name }: { name: string }) {
  const d = paths[name]
  if (!d) return null
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {d}
    </svg>
  )
}
