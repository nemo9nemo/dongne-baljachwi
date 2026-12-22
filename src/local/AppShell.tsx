import type { ReactNode } from 'react'

export type Tab = 'map' | 'timeline' | 'settings'

// 해시 값은 기존 주소(#timeline·#settings)를 북마크한 사용자를 위해 그대로 둔다. 화면 이름만 바뀌었다.
const tabs = [
  { key: 'map', label: '지도', icon: 'M4 6.5 9 4l6 2.5L20 4v13.5L15 20l-6-2.5L4 20zM9 4v13.5M15 6.5V20' },
  { key: 'timeline', label: '기록', icon: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3' },
  { key: 'settings', label: '내 정보', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0' }
] as const

/** 모바일은 하단 탭, 데스크톱(900px 이상)은 왼쪽 레일. 지도가 화면 대부분을 차지하도록 머리말을 두지 않는다. */
export function AppShell({
  tab,
  onNavigate,
  children
}: {
  tab: Tab
  onNavigate: (tab: Tab) => void
  children: ReactNode
}) {
  return (
    <div className="local-app" data-tab={tab}>
      <nav className="local-nav" aria-label="주 메뉴">
        <span className="local-nav-brand" aria-hidden="true">
          발자취
        </span>
        {tabs.map((item) => (
          <button
            type="button"
            key={item.key}
            aria-current={tab === item.key ? 'page' : undefined}
            onClick={() => onNavigate(item.key)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={item.icon} />
            </svg>
            {item.label}
          </button>
        ))}
      </nav>
      <main className="local-main">{children}</main>
    </div>
  )
}
