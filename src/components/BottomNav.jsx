import { useEffect, useState } from 'react';
import Icon from './Icon';

export function useIsMobileViewport(maxWidth = 760) {
  const query = `(max-width: ${maxWidth}px)`;
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  ));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(query);
    const onChange = (event) => setIsMobile(event.matches);
    setIsMobile(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, [query]);

  return isMobile;
}

const TAB_CONFIG = {
  agent: [
    { view: 'dashboard', icon: 'home', label: 'Home' },
    { view: 'calendar', icon: 'cal', label: 'Calendar' },
    { view: 'inbox', icon: 'msg', label: 'Inbox' },
    { view: 'listings', icon: 'home2', label: 'Listings' },
  ],
  owner: [
    { view: 'owner-dashboard', icon: 'home', label: 'Home' },
    { view: 'owner-calendar', icon: 'cal', label: 'Calendar' },
    { view: 'owner-listings', icon: 'home2', label: 'Listings' },
    { view: 'owner-onsite-chat', icon: 'msg', label: 'Chat' },
  ],
  client: [
    { view: 'client-booking', icon: 'home', label: 'Stays' },
    { view: 'client-calendar', icon: 'cal', label: 'Calendar' },
    { view: 'client-messages', icon: 'msg', label: 'Messages' },
    { view: 'client-explore', icon: 'home2', label: 'Explore' },
  ],
  field: [
    { view: 'field-today', icon: 'check', label: 'Today' },
    { view: 'field-messages', icon: 'msg', label: 'Inbox' },
    { view: 'field-calendar', icon: 'cal', label: 'Calendar' },
    { view: 'field-properties', icon: 'home2', label: 'Homes' },
  ],
};

/** Compact fixed bottom tab bar displayed only on mobile viewports. */
export default function BottomNav({
  currentRole,
  activeView,
  go,
  onOpenMore,
  isSidebarOpen = false,
  unreadBadge = 0,
}) {
  const isMobile = useIsMobileViewport();
  if (!isMobile) return null;
  const tabs = TAB_CONFIG[currentRole] || TAB_CONFIG.agent;
  return (
    <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
      {tabs.map((tab) => {
        const isActive = activeView === tab.view;
        const showDot = unreadBadge > 0 && (tab.view === 'inbox' || tab.view === 'client-messages' || tab.view === 'field-messages' || tab.view === 'owner-onsite-chat');
        return (
          <button
            key={tab.view}
            type="button"
            className={`mobile-bottom-tab${isActive ? ' active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => go(tab.view)}
          >
            <span className="mobile-bottom-icon">
              <Icon name={tab.icon} />
              {showDot && <span className="mobile-bottom-dot" aria-hidden="true" />}
            </span>
            <span className="mobile-bottom-label">{tab.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={`mobile-bottom-tab${isSidebarOpen ? ' active' : ''}`}
        aria-expanded={isSidebarOpen}
        aria-controls="sidebar"
        onClick={onOpenMore}
      >
        <span className="mobile-bottom-icon">
          <Icon name="layers" />
        </span>
        <span className="mobile-bottom-label">More</span>
      </button>
    </nav>
  );
}
