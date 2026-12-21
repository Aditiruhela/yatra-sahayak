import React, { useState, Suspense, lazy, useRef, useCallback, useEffect } from 'react';
import { ROUTES } from './constants/appConfig';
import { useAuth } from './hooks/useAuth';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import PageContainer from './components/layout/PageContainer';
import Button from './components/common/Button';
import Loader from './components/common/Loader';
import FloatingAssistantButton from './components/common/FloatingAssistantButton';
import FirstLoginPasswordBanner from './components/common/FirstLoginPasswordBanner';
import DevotionalBackground from './components/layout/DevotionalBackground';
import HomePage from './pages/HomePage';
import BookDarshanPage from './pages/BookDarshanPage';
import GuidelinesPage from './pages/GuidelinesPage';
import MyBookingsPage from './pages/MyBookingsPage';
import HelpPage from './pages/HelpPage';
import AssistantPage from './pages/AssistantPage';
import LoginPage from './pages/LoginPage';

// Lazy-load staff/admin operational pages so scanner libraries do not bloat devotee bundle
const CheckinPage = lazy(() => import('./pages/CheckinPage'));
const CounterBookingPage = lazy(() => import('./pages/CounterBookingPage'));
const AdminInsightsPage = lazy(() => import('./pages/AdminInsightsPage'));

function AccessDenied({ title, message, onLoginClick }) {
  return (
    <PageContainer title={title} width="narrow">
      <div className="panel" style={{ textAlign: 'center', padding: '36px 24px' }}>
        <p style={{ color: 'var(--ink-soft)', lineHeight: 1.6, marginTop: 0 }}>{message}</p>
        <Button variant="primary" onClick={onLoginClick}>
          Sign In to Continue
        </Button>
      </div>
    </PageContainer>
  );
}

export default function App() {
  const [activePage, setActivePage] = useState(ROUTES.HOME);
  const [returnPage, setReturnPage] = useState(ROUTES.HOME);
  const [preserveReturnPage, setPreserveReturnPage] = useState(false);
  const [preselectedDate, setPreselectedDate] = useState('');
  const activePageRef = useRef(activePage);
  useEffect(() => {
    activePageRef.current = activePage;
  }, [activePage]);

  const handleSessionExpired = useCallback(() => {
    const current = activePageRef.current;
    if (current && current !== ROUTES.LOGIN) {
      setReturnPage(current);
      setPreserveReturnPage(true);
    }
    setActivePage(ROUTES.LOGIN);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const {
    authUser,
    isStaffOrAdmin,
    isAdmin,
    sessionExpiredMessage,
    expiredRoleHint,
    clearSessionExpiredMessage,
    loginUser,
    updateAuthUser,
    logoutUser
  } = useAuth({ onSessionExpired: handleSessionExpired });

  const navigateTo = (page) => {
    if (page === ROUTES.LOGIN) {
      setReturnPage(activePage);
      setPreserveReturnPage(false);
    } else if (activePage === ROUTES.LOGIN) {
      clearSessionExpiredMessage();
      setPreserveReturnPage(false);
    }
    if (page !== ROUTES.BOOK) {
      setPreselectedDate('');
    }
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBookWithDate = (dateStr) => {
    setPreselectedDate(dateStr || '');
    setActivePage(ROUTES.BOOK);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoginSuccess = (token, user, customReturnPage) => {
    const nextRoute = loginUser(token, user, customReturnPage || returnPage || ROUTES.HOME);
    setPreserveReturnPage(false);
    setActivePage(nextRoute);
  };

  const handleLogout = () => {
    const homeRoute = logoutUser();
    setReturnPage(homeRoute);
    setPreserveReturnPage(false);
    setActivePage(homeRoute);
  };

  const openLoginWithReturn = (targetRoute) => {
    setReturnPage(targetRoute);
    setPreserveReturnPage(true);
    setActivePage(ROUTES.LOGIN);
  };

  return (
    <div className="app-shell">
      <DevotionalBackground />
      <Navbar
        activePage={activePage}
        onNavigate={navigateTo}
        authUser={authUser}
        onLogout={handleLogout}
      />

      <main className="app-main">
        <FirstLoginPasswordBanner authUser={authUser} onPasswordUpdated={updateAuthUser} />
        {activePage === ROUTES.HOME && (
          <HomePage onNavigate={navigateTo} onBookWithDate={handleBookWithDate} />
        )}

        {activePage === ROUTES.BOOK && (
          <BookDarshanPage
            authUser={authUser}
            onNavigate={navigateTo}
            onLoginClick={() => openLoginWithReturn(ROUTES.BOOK)}
            initialDate={preselectedDate}
          />
        )}

        {activePage === ROUTES.GUIDELINES && <GuidelinesPage onNavigate={navigateTo} />}

        {activePage === ROUTES.MY_BOOKINGS && (
          <MyBookingsPage
            authUser={authUser}
            onNavigate={navigateTo}
            onLoginClick={() => openLoginWithReturn(ROUTES.MY_BOOKINGS)}
          />
        )}

        {activePage === ROUTES.HELP && <HelpPage authUser={authUser} onNavigate={navigateTo} />}

        {activePage === ROUTES.ASSISTANT && (
          <AssistantPage authUser={authUser} onNavigate={navigateTo} />
        )}

        <Suspense fallback={<Loader message="Loading portal workspace..." />}>
          {activePage === ROUTES.CHECKIN &&
            (isStaffOrAdmin ? (
              <CheckinPage authUser={authUser} />
            ) : (
              <AccessDenied
                title="Gate Check-in: Staff Only"
                message="Gate check-in and QR verification are restricted to authorised temple staff."
                onLoginClick={() => openLoginWithReturn(ROUTES.CHECKIN)}
              />
            ))}

          {activePage === ROUTES.COUNTER &&
            (isStaffOrAdmin ? (
              <CounterBookingPage authUser={authUser} />
            ) : (
              <AccessDenied
                title="Counter Desk: Staff Only"
                message="Walk-in counter quota passes can only be issued by authorised counter staff."
                onLoginClick={() => openLoginWithReturn(ROUTES.COUNTER)}
              />
            ))}

          {activePage === ROUTES.INSIGHTS &&
            (isAdmin ? (
              <AdminInsightsPage />
            ) : (
              <AccessDenied
                title="Admin Insights: Restricted"
                message="Temple quota governance, privacy analytics, and booking breakdowns are restricted to Admins."
                onLoginClick={() => openLoginWithReturn(ROUTES.INSIGHTS)}
              />
            ))}
        </Suspense>

        {activePage === ROUTES.LOGIN && (
          <LoginPage
            onLoginSuccess={handleLoginSuccess}
            returnTo={returnPage}
            preserveReturn={preserveReturnPage}
            sessionMessage={sessionExpiredMessage}
            defaultRoleTab={
              expiredRoleHint === 'admin' || expiredRoleHint === 'staff' ? 'staff' : null
            }
          />
        )}
      </main>

      <FloatingAssistantButton activePage={activePage} onNavigate={navigateTo} />
      <Footer />
    </div>
  );
}
