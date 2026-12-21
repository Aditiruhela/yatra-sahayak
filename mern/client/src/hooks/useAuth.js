import { useState, useCallback, useEffect, useRef } from 'react';
import { ROLES, ROUTES } from '../constants/appConfig';
import { authService } from '../services/authService';
import {
  clearStoredSession,
  getStoredSession,
  sanitizeAuthUser,
  setStoredSession,
  subscribeAuthEvents
} from '../services/apiClient';

const ADMIN_ALLOWED_ROUTES = new Set([
  ROUTES.INSIGHTS,
  ROUTES.CHECKIN,
  ROUTES.COUNTER,
  ROUTES.BOOK,
  ROUTES.MY_BOOKINGS,
  ROUTES.GUIDELINES,
  ROUTES.HELP,
  ROUTES.ASSISTANT
]);

const STAFF_ALLOWED_ROUTES = new Set([
  ROUTES.CHECKIN,
  ROUTES.COUNTER,
  ROUTES.BOOK,
  ROUTES.MY_BOOKINGS,
  ROUTES.GUIDELINES,
  ROUTES.HELP,
  ROUTES.ASSISTANT
]);

const PILGRIM_ALLOWED_ROUTES = new Set([
  ROUTES.BOOK,
  ROUTES.MY_BOOKINGS,
  ROUTES.GUIDELINES,
  ROUTES.HELP,
  ROUTES.ASSISTANT
]);

function resolvePostLoginRoute(user, fallbackRoute = ROUTES.HOME) {
  const role = user?.role === 'visitor' ? ROLES.PILGRIM : user?.role;
  const hasSpecificIntended =
    fallbackRoute &&
    fallbackRoute !== ROUTES.HOME &&
    fallbackRoute !== ROUTES.LOGIN;

  if (role === ROLES.ADMIN) {
    if (hasSpecificIntended && ADMIN_ALLOWED_ROUTES.has(fallbackRoute)) {
      return fallbackRoute;
    }
    return ROUTES.INSIGHTS;
  }

  if (role === ROLES.STAFF) {
    if (hasSpecificIntended && STAFF_ALLOWED_ROUTES.has(fallbackRoute)) {
      return fallbackRoute;
    }
    return ROUTES.CHECKIN;
  }

  if (hasSpecificIntended && PILGRIM_ALLOWED_ROUTES.has(fallbackRoute)) {
    return fallbackRoute;
  }
  return ROUTES.BOOK;
}

export function useAuth({ onSessionExpired } = {}) {
  const [authUser, setAuthUser] = useState(getStoredSession);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState('');
  const [expiredRoleHint, setExpiredRoleHint] = useState(null);
  const onSessionExpiredRef = useRef(onSessionExpired);

  useEffect(() => {
    onSessionExpiredRef.current = onSessionExpired;
  }, [onSessionExpired]);

  useEffect(() => {
    return subscribeAuthEvents((ev) => {
      if (ev.type === 'refreshed' && ev.user) {
        setAuthUser(sanitizeAuthUser(ev.user));
        setSessionExpiredMessage('');
        setExpiredRoleHint(null);
      } else if (ev.type === 'expired') {
        clearStoredSession();
        setAuthUser(null);
        setExpiredRoleHint(ev.previousRole || null);
        const msg = ev.message || 'Your session has expired. Please sign in again.';
        setSessionExpiredMessage(msg);
        if (onSessionExpiredRef.current) {
          onSessionExpiredRef.current({ message: msg, previousRole: ev.previousRole || null });
        }
      }
    });
  }, []);

  // Reconcile persisted localStorage session on boot/reload without keeping phantom identity
  useEffect(() => {
    const initial = getStoredSession();
    if (!initial || !initial.token) return undefined;

    let active = true;
    authService
      .getMe()
      .then((res) => {
        if (!active || !res?.user) return;
        setAuthUser(prev => {
          const latestToken = getStoredSession()?.token || prev?.token || initial.token;
          const updated = setStoredSession(latestToken, { ...(prev || {}), ...res.user });
          return updated;
        });
      })
      .catch(() => {
        // 401 expiry/refresh failure is handled deterministically by apiClient 'expired' event;
        // transient network failures keep current local session intact.
      });

    return () => {
      active = false;
    };
  }, []);

  const clearSessionExpiredMessage = useCallback(() => {
    setSessionExpiredMessage('');
    setExpiredRoleHint(null);
  }, []);

  const loginUser = useCallback((token, user, fallbackRoute = ROUTES.HOME) => {
    const cleanUser = sanitizeAuthUser(user) || {};
    const authData = setStoredSession(token, cleanUser);
    setAuthUser(authData);
    setSessionExpiredMessage('');
    setExpiredRoleHint(null);

    return resolvePostLoginRoute(authData, fallbackRoute);
  }, []);

  const updateAuthUser = useCallback((updatedUser) => {
    setAuthUser(prev => {
      if (!prev) return prev;
      const latestToken = updatedUser?.token || getStoredSession()?.token || prev.token;
      return setStoredSession(latestToken, { ...prev, ...updatedUser });
    });
  }, []);

  const logoutUser = useCallback(() => {
    setAuthUser(null);
    setSessionExpiredMessage('');
    setExpiredRoleHint(null);
    clearStoredSession();
    authService.logout();
    return ROUTES.HOME;
  }, []);

  const isStaffOrAdmin = Boolean(
    authUser && (authUser.role === ROLES.STAFF || authUser.role === ROLES.ADMIN)
  );
  const isAdmin = Boolean(authUser && authUser.role === ROLES.ADMIN);

  return {
    authUser,
    isStaffOrAdmin,
    isAdmin,
    sessionExpiredMessage,
    expiredRoleHint,
    clearSessionExpiredMessage,
    loginUser,
    updateAuthUser,
    logoutUser
  };
}
