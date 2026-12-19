import { useState, useCallback } from 'react';
import { ROLES, ROUTES, STORAGE_KEYS } from '../constants/appConfig';
import { authService } from '../services/authService';

function getStoredUser() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.AUTH);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function useAuth() {
  const [authUser, setAuthUser] = useState(getStoredUser);

  const loginUser = useCallback((token, user, fallbackRoute = ROUTES.HOME) => {
    const authData = { token, ...user };
    setAuthUser(authData);
    try {
      localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify(authData));
    } catch {
      // Ignore storage error
    }

    if (user.role === ROLES.ADMIN) return ROUTES.INSIGHTS;
    if (user.role === ROLES.STAFF) return ROUTES.CHECKIN;
    return fallbackRoute;
  }, []);

  const updateAuthUser = useCallback((updatedUser) => {
    setAuthUser(prev => {
      if (!prev) return prev;
      const merged = { ...prev, ...updatedUser };
      try {
        localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify(merged));
      } catch {
        // Ignore storage error
      }
      return merged;
    });
  }, []);

  const logoutUser = useCallback(() => {
    setAuthUser(null);
    try {
      localStorage.removeItem(STORAGE_KEYS.AUTH);
    } catch {
      // Ignore storage error
    }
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
    loginUser,
    updateAuthUser,
    logoutUser
  };
}
