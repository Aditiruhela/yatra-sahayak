import React, { useState } from 'react';
import { ROLES, ROUTES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import LanguageSelector from '../common/LanguageSelector';
import { TempleBrandIcon, MenuHamburgerIcon, CloseIcon } from '../common/Icons';

function getNavLinks(role, navCopy) {
  const roadmapLabel = navCopy.roadmap || 'Roadmap & Projects';

  if (role === ROLES.ADMIN) {
    return [
      { id: ROUTES.HOME, label: navCopy.home },
      { id: ROUTES.ROADMAP, label: roadmapLabel },
      { id: ROUTES.INSIGHTS, label: navCopy.insights },
      { id: ROUTES.CHECKIN, label: navCopy.checkin },
      { id: ROUTES.COUNTER, label: navCopy.counter },
      { id: ROUTES.HELP, label: navCopy.help }
    ];
  }

  if (role === ROLES.STAFF) {
    return [
      { id: ROUTES.HOME, label: navCopy.home },
      { id: ROUTES.ROADMAP, label: roadmapLabel },
      { id: ROUTES.CHECKIN, label: navCopy.checkin },
      { id: ROUTES.COUNTER, label: navCopy.counter },
      { id: ROUTES.BOOK, label: navCopy.book },
      { id: ROUTES.HELP, label: navCopy.help }
    ];
  }

  return [
    { id: ROUTES.HOME, label: navCopy.home },
    { id: ROUTES.ROADMAP, label: roadmapLabel },
    { id: ROUTES.BOOK, label: navCopy.book },
    { id: ROUTES.GUIDELINES, label: navCopy.guidelines },
    { id: ROUTES.MY_BOOKINGS, label: navCopy.myBookings },
    { id: ROUTES.HELP, label: navCopy.help }
  ];
}

export default function Navbar({ activePage, onNavigate, authUser, onLogout }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { copy } = useLanguage();

  const navLinks = getNavLinks(authUser?.role, copy.nav);

  const handleNavClick = (routeId) => {
    onNavigate(routeId);
    setMenuOpen(false);
  };

  const isRouteActive = (routeId) => {
    if (routeId === ROUTES.HELP && activePage === ROUTES.ASSISTANT) return true;
    return activePage === routeId;
  };

  const renderUserSection = () => {
    if (!authUser) {
      return (
        <button
          type="button"
          className="nav-login-btn"
          onClick={() => handleNavClick(ROUTES.LOGIN)}
        >
          {copy.nav.loginSignup}
        </button>
      );
    }

    const badgeRoleClass =
      authUser.role === ROLES.ADMIN
        ? 'admin'
        : authUser.role === ROLES.STAFF
          ? 'staff'
          : '';

    return (
      <div className="nav-user-group">
        <span className={`nav-user-badge ${badgeRoleClass}`}>
          {authUser.name || authUser.username || 'Devotee'}
        </span>
        <button
          type="button"
          className="nav-logout-btn"
          onClick={() => {
            onLogout();
            setMenuOpen(false);
          }}
        >
          {copy.nav.logout}
        </button>
      </div>
    );
  };

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <button
          type="button"
          className="brand-btn"
          onClick={() => handleNavClick(ROUTES.HOME)}
        >
          <TempleBrandIcon className="brand-icon" />
          <span className="brand-text-group">
            <span className="brand-title">{copy.brand.title}</span>
            <span className="brand-subtitle">{copy.brand.subtitle}</span>
          </span>
        </button>

        <nav className="nav-center" aria-label="Primary Navigation">
          {navLinks.map(link => (
            <button
              key={link.id}
              type="button"
              className={`nav-link ${isRouteActive(link.id) ? 'active' : ''}`}
              onClick={() => handleNavClick(link.id)}
            >
              {link.label}
            </button>
          ))}
        </nav>

        <div className="nav-actions">
          <LanguageSelector />
          {renderUserSection()}
          <button
            type="button"
            className="nav-toggle"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(prev => !prev)}
          >
            {menuOpen ? <CloseIcon size={20} /> : <MenuHamburgerIcon size={20} />}
          </button>
        </div>
      </div>

      <div className={`nav-mobile-drawer ${menuOpen ? 'open' : ''}`}>
        {navLinks.map(link => (
          <button
            key={link.id}
            type="button"
            className={`nav-link ${isRouteActive(link.id) ? 'active' : ''}`}
            onClick={() => handleNavClick(link.id)}
          >
            {link.label}
          </button>
        ))}
        <div style={{ paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
          {renderUserSection()}
        </div>
      </div>
    </header>
  );
}
