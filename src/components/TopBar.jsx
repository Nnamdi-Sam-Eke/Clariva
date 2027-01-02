import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import PWAInstallButton from './PWAInstallButton';

export default function TopBar({
  currentRole,
  currentOwner,
  currentGuestClient,
  currentAgent,
  currentStaff,
  isDemoMode = false,
  setRole,
  ownerById,
  guestById,
  fieldStaffById,
  BRAND_TAG,
  SEARCH_LABEL,
  AGENTS,
  GUESTS,
  OWNERS,
  FIELD_STAFF = [],
  setCurrentOwner,
  setCurrentGuestClient,
  setCurrentAgent,
  setCurrentStaff,
  onToggleSidebar,
  isSidebarOpen,
  searchQuery,
  searchResults,
  isSearchOpen,
  onSearchQueryChange,
  onSearchFocus,
  onSearchBlur,
  onSearchSelect,
  onCloseSearch,
  isOperatingAsSubagent = false,
  currentAgentRecord = null,
  profileNameOverride = '',
  profilePhotoURL = '',
  profileEmail = '',
  returnToOwnerPortal = null,
  linkedOwnerName = '',
  onOpenProfile,
  onOpenSettings = null,
  onSignOut = null,
  unreadNotifications = 0,
  onOpenNotifications,
  theme = 'light',
  onToggleTheme = null,
}) {
  const [activeResult, setActiveResult] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const menuRef = useRef(null);
  const mobileSearchRef = useRef(null);

  useEffect(() => {
    if (mobileSearchOpen) mobileSearchRef.current?.focus();
  }, [mobileSearchOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const showAccountMenu = Boolean(onSignOut);
  const brandLabel = isOperatingAsSubagent ? 'Sub-agent' : BRAND_TAG[currentRole];
  const resolvedProfileName = currentRole === 'agent'
    ? currentAgentRecord?.name || 'Agent'
    : currentRole === 'owner'
      ? ownerById(currentOwner)?.name || 'Owner'
      : currentRole === 'client'
        ? guestById(currentGuestClient)?.name || 'Guest'
        : fieldStaffById?.(currentStaff)?.name || 'On-site';
  const profileName = profileNameOverride || resolvedProfileName;
  const profileInitials = profileName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const canOpenProfile = ['agent', 'owner', 'client', 'field'].includes(currentRole);
  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape') {
      onCloseSearch();
      return;
    }
    if (!searchResults.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveResult((index) => (index + 1) % searchResults.length);
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveResult((index) => (index - 1 + searchResults.length) % searchResults.length);
    }
    if (event.key === 'Enter' && isSearchOpen) {
      event.preventDefault();
      onSearchSelect(searchResults[activeResult] || searchResults[0]);
    }
  };

  return (
    <header className="topbar">
      <button
        className="mobile-menu-toggle"
        type="button"
        aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={isSidebarOpen}
        aria-controls="sidebar"
        onClick={onToggleSidebar}
      >
        <span />
        <span />
        <span />
      </button>
      <div className="brand">
        <span className="brand-mark" />Clariva<span className="brand-role-tag" id="brand-role-tag">{brandLabel}</span>
      </div>
      <div className="search-container">
        <div className="search">
        <Icon name="search" className="search-icon" />
        <input
          id="global-search"
          type="search"
          role="combobox"
          aria-label={SEARCH_LABEL[currentRole]}
          aria-autocomplete="list"
          aria-expanded={isSearchOpen && searchQuery.trim().length >= 2}
          aria-controls="global-search-results"
          aria-activedescendant={isSearchOpen && searchQuery.trim().length >= 2 && searchResults[activeResult] ? `search-result-${searchResults[activeResult].id}` : undefined}
          placeholder={SEARCH_LABEL[currentRole]}
          value={searchQuery}
          onChange={(event) => {
            setActiveResult(0);
            onSearchQueryChange(event.target.value);
          }}
          onFocus={onSearchFocus}
          onBlur={onSearchBlur}
          onKeyDown={handleSearchKeyDown}
        />
        </div>
        {isSearchOpen && searchQuery.trim().length >= 2 && (
        <div className="search-results" id="global-search-results" role="listbox" aria-label="Search results">
          {searchResults.length ? searchResults.map((result, index) => (
            <button
              key={`${result.type}-${result.id}`}
              id={`search-result-${result.id}`}
              className={`search-result ${index === activeResult ? 'active' : ''}`}
              type="button"
              role="option"
              aria-selected={index === activeResult}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSearchSelect(result)}
            >
              <span>{result.label}</span>
              <span className="search-result-detail">{result.detail}</span>
            </button>
          )) : <div className="search-empty" role="status">No matching records.</div>}
        </div>
        )}
      </div>
      <div className="topbar-right">
        {isDemoMode && (
          <>
            <div
              className="role-switch"
              id="role-switch"
              role="group"
              aria-label="Switch app role"
              style={{ '--role-idx': Math.max(0, ['agent', 'owner', 'client', 'field'].indexOf(currentRole)) }}
            >
              <span className="role-switch-thumb" aria-hidden="true" />
              {['agent', 'owner', 'client', 'field'].map((role) => (
                <button key={role} className={`role-btn ${currentRole === role ? 'active' : ''}`} type="button" data-role={role} onClick={() => setRole(role)}>
                  {role === 'agent' ? 'Agent' : role === 'owner' ? 'Owner' : role === 'client' ? 'Client' : 'On-site'}
                </button>
              ))}
            </div>
            <select
              className="role-select"
              id="role-person-select"
              aria-label={`Select ${currentRole} account`}
              value={currentRole === 'owner' ? currentOwner : currentRole === 'client' ? currentGuestClient : currentRole === 'field' ? currentStaff : currentAgent}
              onChange={(e) => {
                if (currentRole === 'owner') setCurrentOwner(e.target.value);
                if (currentRole === 'client') setCurrentGuestClient(e.target.value);
                if (currentRole === 'agent') setCurrentAgent(e.target.value);
                if (currentRole === 'field') setCurrentStaff?.(e.target.value);
              }}
            >
              {currentRole === 'owner' && OWNERS.map((o) => <option key={o.id} value={o.id}>Viewing as {o.name}</option>)}
              {currentRole === 'client' && GUESTS.map((g) => <option key={g.id} value={g.id}>Viewing as {g.name}</option>)}
              {currentRole === 'agent' && AGENTS.map((a) => <option key={a.id} value={a.id}>Viewing as {a.name}</option>)}
              {currentRole === 'field' && FIELD_STAFF.map((f) => <option key={f.id} value={f.id}>Viewing as {f.name}</option>)}
            </select>
          </>
        )}
        <button
          type="button"
          className="mobile-search-toggle"
          aria-label={mobileSearchOpen ? 'Close search' : 'Search'}
          aria-expanded={mobileSearchOpen}
          onClick={() => setMobileSearchOpen((open) => !open)}
        >
          <Icon name="search" />
        </button>
        <PWAInstallButton compact variant="ghost" />
        {onToggleTheme && (
          <button
            type="button"
            className={`theme-toggle-btn ${theme === 'dark' ? 'is-dark' : ''}`}
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <span className="theme-icon-sun" aria-hidden="true"><Icon name="sun" /></span>
            <span className="theme-icon-moon" aria-hidden="true"><Icon name="moon" /></span>
          </button>
        )}
        {onOpenNotifications && (
          <button type="button" className="bell-btn" onClick={onOpenNotifications} aria-label={unreadNotifications ? `Notification center, ${unreadNotifications} unread` : 'Notification center'}>
            <Icon name="bell" />
            {unreadNotifications > 0 && <span className="bell-count" aria-hidden="true">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}
          </button>
        )}
        <div className="sync-pill" id="context-pill">
          {isOperatingAsSubagent
            ? 'Operating as Sub-agent'
            : linkedOwnerName && currentRole === 'agent'
              ? `Agent · linked to ${linkedOwnerName}`
              : currentRole === 'agent'
                ? 'Channels synced · 2m ago'
                : currentRole === 'field'
                  ? 'Synced with office'
                  : currentRole === 'owner'
                    ? 'Owner portal'
                    : 'Guest view'}
        </div>
        {isOperatingAsSubagent && returnToOwnerPortal && (
          <button
            className="btn btn-ghost"
            type="button"
            onClick={returnToOwnerPortal}
            style={{ fontSize: 12, padding: '6px 10px', whiteSpace: 'nowrap' }}
          >
            Return to Owner portal
          </button>
        )}
        {showAccountMenu ? (
          <div className="avatar-menu-wrap" ref={menuRef}>
            <button
              className="avatar avatar-button"
              id="avatar"
              type="button"
              title="Account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className="sr-only">{`Account menu for ${profileName}`}</span>
              {profilePhotoURL
                ? <img src={profilePhotoURL} alt="" />
                : <span aria-hidden="true">{profileInitials}</span>}
            </button>
            {menuOpen && (
              <div className="avatar-menu" role="menu" aria-label="Account menu">
                <div className="avatar-menu-head">
                  <strong className="avatar-menu-name">{profileName}</strong>
                  {profileEmail && <span className="avatar-menu-email">{profileEmail}</span>}
                  <span className="avatar-menu-role">{brandLabel}</span>
                </div>
                <div className="avatar-menu-divider" />
                {isOperatingAsSubagent && returnToOwnerPortal && (
                  <button
                    type="button"
                    role="menuitem"
                    className="avatar-menu-item"
                    onClick={() => { setMenuOpen(false); returnToOwnerPortal(); }}
                  >
                    <Icon name="chevronLeft" />
                    <span>Return to Owner portal</span>
                  </button>
                )}
                {canOpenProfile && (
                  <button
                    type="button"
                    role="menuitem"
                    className="avatar-menu-item"
                    onClick={() => { setMenuOpen(false); onOpenProfile?.(); }}
                  >
                    <Icon name="user" />
                    <span>View profile</span>
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    role="menuitem"
                    className="avatar-menu-item"
                    onClick={() => { setMenuOpen(false); onOpenSettings(); }}
                  >
                    <Icon name="gear" />
                    <span>Settings</span>
                  </button>
                )}
                <div className="avatar-menu-divider" />
                {linkedOwnerName && currentRole === 'agent' && (
                  <button
                    type="button"
                    role="menuitem"
                    className="avatar-menu-item"
                    onClick={() => { setMenuOpen(false); onSignOut(); }}
                  >
                    <Icon name="chevronLeft" />
                    <span>Switch account</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="avatar-menu-item avatar-menu-item--danger"
                  onClick={() => { setMenuOpen(false); onSignOut(); }}
                >
                  <Icon name="logOut" />
                  <span>Log out</span>
                </button>
              </div>
            )}
          </div>
        ) : canOpenProfile ? (
          <button
            className="avatar avatar-button"
            id="avatar"
            type="button"
            title="View profile"
            onClick={onOpenProfile}
          >
            <span className="sr-only">{`View ${profileName}'s profile`}</span>
            {profilePhotoURL
              ? <img src={profilePhotoURL} alt="" />
              : <span aria-hidden="true">{profileInitials}</span>}
          </button>
        ) : (
          <div className="avatar" id="avatar">{profileInitials}</div>
        )}
      </div>
      {mobileSearchOpen && (
        <div className="mobile-search-overlay" role="search">
          <div className="mobile-search-bar">
            <Icon name="search" className="search-icon" />
            <input
              ref={mobileSearchRef}
              type="search"
              aria-label={SEARCH_LABEL[currentRole]}
              placeholder={SEARCH_LABEL[currentRole]}
              value={searchQuery}
              onChange={(event) => {
                setActiveResult(0);
                onSearchQueryChange(event.target.value);
              }}
              onFocus={onSearchFocus}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setMobileSearchOpen(false);
                  onCloseSearch();
                  return;
                }
                handleSearchKeyDown(event);
              }}
            />
            <button
              type="button"
              className="mobile-search-close"
              aria-label="Close search"
              onClick={() => {
                setMobileSearchOpen(false);
                onCloseSearch();
              }}
            >
              ×
            </button>
          </div>
          {searchQuery.trim().length >= 2 && (
            <div className="search-results mobile-search-results" role="listbox" aria-label="Search results">
              {searchResults.length ? searchResults.map((result, index) => (
                <button
                  key={`m-${result.type}-${result.id}`}
                  className={`search-result ${index === activeResult ? 'active' : ''}`}
                  type="button"
                  role="option"
                  aria-selected={index === activeResult}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onSearchSelect(result);
                    setMobileSearchOpen(false);
                  }}
                >
                  <span>{result.label}</span>
                  <span className="search-result-detail">{result.detail}</span>
                </button>
              )) : <div className="search-empty" role="status">No matching records.</div>}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
