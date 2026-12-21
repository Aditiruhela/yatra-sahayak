import { STORAGE_KEYS } from '../constants/appConfig';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';

const SENSITIVE_STORAGE_KEYS = [
  'refreshToken',
  'password',
  'passwordHash',
  'accessPin',
  'accessPinHash',
  'otp',
  'codeHash'
];

const authEventListeners = new Set();
let refreshInFlightPromise = null;
let lastRefreshResult = null;

export function subscribeAuthEvents(listener) {
  if (typeof listener !== 'function') return () => {};
  authEventListeners.add(listener);
  return () => {
    authEventListeners.delete(listener);
  };
}

function emitAuthEvent(type, payload = {}) {
  for (const listener of authEventListeners) {
    try {
      listener({ type, ...payload });
    } catch {
      // Never allow subscriber UI errors to break API handling
    }
  }
}

export function sanitizeAuthUser(user) {
  if (!user || typeof user !== 'object') return null;
  const clean = { ...user };
  for (const key of SENSITIVE_STORAGE_KEYS) {
    if (key in clean) delete clean[key];
  }
  return clean;
}

export function getStoredSession() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.AUTH);
    if (saved) {
      const parsed = JSON.parse(saved);
      return sanitizeAuthUser(parsed);
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function getStoredToken() {
  return getStoredSession()?.token || null;
}

export function setStoredSession(token, user) {
  const safeUser = sanitizeAuthUser(user) || {};
  const session = { ...safeUser, token };
  try {
    localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify(session));
  } catch {
    // Ignore storage write errors
  }
  return session;
}

export function clearStoredSession() {
  lastRefreshResult = null;
  try {
    localStorage.removeItem(STORAGE_KEYS.AUTH);
  } catch {
    // Ignore storage remove errors
  }
}

function normalizeEndpointPath(endpoint) {
  let rawPath = endpoint;
  if (String(endpoint).startsWith('http')) {
    try {
      rawPath = new URL(endpoint).pathname;
    } catch {
      rawPath = endpoint;
    }
  }
  const cleanPath = String(rawPath).split('?')[0];
  return cleanPath.startsWith('/api/') ? cleanPath.slice(4) : cleanPath;
}

function isAuthInitiationOrPublicEndpoint(endpoint) {
  const p = normalizeEndpointPath(endpoint);
  return /^\/auth\/(login|refresh|logout|interim-login|register-visitor|otp\/|phone\/|email\/|visitor-verify|google|firebase|providers)/.test(p);
}

function createRequestIdempotencyKey() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `req-${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseRetryAfterMs(headerValue, data) {
  if (headerValue) {
    const trimmed = String(headerValue).trim();
    const asSeconds = Number(trimmed);
    if (Number.isFinite(asSeconds) && asSeconds >= 0) {
      return Math.round(asSeconds * 1000);
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }
  if (data && Number.isFinite(Number(data.retryAfterSeconds)) && Number(data.retryAfterSeconds) >= 0) {
    return Math.round(Number(data.retryAfterSeconds) * 1000);
  }
  return null;
}

async function performSingleFlightRefresh() {
  if (!refreshInFlightPromise) {
    refreshInFlightPromise = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });

      const data = await res.json().catch(() => ({}));
      const newToken = data?.token || data?.accessToken;

      if (!res.ok || !newToken) {
        const previousSession = getStoredSession();
        clearStoredSession();
        emitAuthEvent('expired', {
          message: SESSION_EXPIRED_MESSAGE,
          previousRole: previousSession?.role || null
        });
        const err = new Error(SESSION_EXPIRED_MESSAGE);
        err.status = res.status || 401;
        err.code = data?.code || 'REFRESH_FAILED';
        err.sessionExpired = true;
        err.data = data;
        throw err;
      }

      const prevSession = getStoredSession();
      const mergedUser = data.user
        ? sanitizeAuthUser(data.user)
        : sanitizeAuthUser(prevSession || {});
      const updatedSession = setStoredSession(newToken, mergedUser);
      lastRefreshResult = {
        token: newToken,
        user: updatedSession,
        completedAt: Date.now()
      };
      emitAuthEvent('refreshed', { token: newToken, user: updatedSession });
      return { token: newToken, user: updatedSession };
    })().finally(() => {
      refreshInFlightPromise = null;
    });
  }

  return refreshInFlightPromise;
}

export async function apiRequest(endpoint, options = {}) {
  const url = endpoint.startsWith('http')
    ? endpoint
    : `${API_BASE}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  const {
    skipAuthRefresh = false,
    _retry = false,
    _rateLimitRetry = false,
    token: explicitToken,
    ...restOptions
  } = options;

  const headers = {
    'Content-Type': 'application/json',
    ...(restOptions.headers || {})
  };

  const hasBookingScopedToken = Boolean(
    explicitToken ||
    headers['X-Booking-Token'] ||
    headers['x-booking-token']
  );

  const method = String(restOptions.method || 'GET').toUpperCase();
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  if (
    isMutation &&
    !isAuthInitiationOrPublicEndpoint(endpoint) &&
    !headers['X-Idempotency-Key'] &&
    !headers['x-idempotency-key']
  ) {
    headers['X-Idempotency-Key'] = createRequestIdempotencyKey();
  }

  const storedSession = getStoredSession();
  const hadStoredSession = Boolean(storedSession && storedSession.token);
  const token = explicitToken || storedSession?.token || null;
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const requestStartedAt = Date.now();
  const response = await fetch(url, {
    ...restOptions,
    headers,
    credentials: 'include'
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 429) {
    const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('Retry-After'), data);
    const retryAfterSeconds = retryAfterMs != null ? Math.ceil(retryAfterMs / 1000) : null;
    const isSafeRead = ['GET', 'HEAD'].includes(method);
    const canRetryBounded429 =
      isSafeRead &&
      !_rateLimitRetry &&
      !isAuthInitiationOrPublicEndpoint(endpoint) &&
      retryAfterMs != null &&
      retryAfterMs > 0 &&
      retryAfterMs <= 2500;

    if (canRetryBounded429) {
      await new Promise(resolve => setTimeout(resolve, retryAfterMs));
      return apiRequest(endpoint, {
        ...options,
        _rateLimitRetry: true
      });
    }

    const rateMsg = data.error || data.message || `Too many requests. Please try again${retryAfterSeconds ? ` after ${retryAfterSeconds}s` : ' shortly'}.`;
    const rateErr = new Error(rateMsg);
    rateErr.status = 429;
    rateErr.rateLimited = true;
    rateErr.retryAfterSeconds = retryAfterSeconds;
    rateErr.data = data;
    throw rateErr;
  }

  if (response.status === 401) {
    const canAutoRefresh =
      !skipAuthRefresh &&
      !_retry &&
      !hasBookingScopedToken &&
      !isAuthInitiationOrPublicEndpoint(endpoint) &&
      hadStoredSession;

    if (canAutoRefresh) {
      let renewedToken = null;
      const latestSession = getStoredSession();
      const latestToken = latestSession?.token || null;

      if (latestToken && token && latestToken !== token) {
        renewedToken = latestToken;
      } else if (!latestSession || !latestToken) {
        const expErr = new Error(SESSION_EXPIRED_MESSAGE);
        expErr.status = 401;
        expErr.sessionExpired = true;
        throw expErr;
      } else if (
        lastRefreshResult &&
        lastRefreshResult.token &&
        lastRefreshResult.completedAt >= requestStartedAt - 100
      ) {
        renewedToken = lastRefreshResult.token;
      } else {
        const refreshed = await performSingleFlightRefresh();
        renewedToken = refreshed.token;
      }

      const retryHeaders = {
        ...headers,
        Authorization: `Bearer ${renewedToken}`
      };

      const retryResponse = await fetch(url, {
        ...restOptions,
        headers: retryHeaders,
        credentials: 'include'
      });

      const retryData = await retryResponse.json().catch(() => ({}));
      if (retryResponse.ok) {
        return retryData;
      }

      if (retryResponse.status === 401) {
        const previousSession = getStoredSession();
        clearStoredSession();
        emitAuthEvent('expired', {
          message: SESSION_EXPIRED_MESSAGE,
          previousRole: previousSession?.role || null
        });
      }

      const retryErrMsg = retryData.error || retryData.message || `Request failed (Status: ${retryResponse.status})`;
      const retryErr = new Error(retryErrMsg);
      retryErr.status = retryResponse.status;
      retryErr.data = retryData;
      throw retryErr;
    }

    if (
      !hasBookingScopedToken &&
      !isAuthInitiationOrPublicEndpoint(endpoint) &&
      hadStoredSession &&
      _retry
    ) {
      const previousSession = getStoredSession();
      clearStoredSession();
      emitAuthEvent('expired', {
        message: SESSION_EXPIRED_MESSAGE,
        previousRole: previousSession?.role || null
      });
    }
  }

  if (!response.ok) {
    const errorMsg = data.error || data.message || `Request failed (Status: ${response.status})`;
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
