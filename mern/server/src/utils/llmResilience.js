/**
 * llmResilience.js — Rate-Limit Protection, Circuit Breakers, Retry-After Backoff, and Safe Public TTL Cache.
 *
 * Designed for free-tier cloud & AI quotas:
 * - Parses HTTP Retry-After headers and Gemini JSON RetryInfo delays.
 * - Never retry-storms on HTTP 429 or 401/403 auth errors; opens a per-provider circuit breaker instead.
 * - Performs bounded exponential backoff with jitter only for transient 5xx/network errors.
 * - Provides a bounded in-memory TTL cache strictly for public informational answers
 *   (never stores personal bookings, user-scoped responses, live slot counts, or security blocks).
 */

const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_BASE_DELAY_MS = 350;
const DEFAULT_MAX_INLINE_WAIT_MS = 2500;
const DEFAULT_429_COOLDOWN_MS = 30 * 1000;
const DEFAULT_AUTH_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_OUTAGE_COOLDOWN_MS = 30 * 1000;

const providerStates = new Map();

function getProviderState(name) {
  if (!providerStates.has(name)) {
    providerStates.set(name, {
      name,
      status: 'LIVE',
      cooldownUntil: 0,
      lastError: null,
      lastErrorType: null,
      lastSuccessAt: null,
      consecutiveFailures: 0,
      callsAttempted: 0,
      callsSkippedByBreaker: 0,
      rateLimitHits: 0
    });
  }
  return providerStates.get(name);
}

/**
 * Parse Retry-After from Response headers, Error object, or Gemini RetryInfo string.
 * Returns delay in milliseconds, or null if unavailable.
 */
function parseRetryAfterMs(source) {
  if (!source) return null;

  // 1. Fetch Headers object or plain header bag
  const headers = source.headers;
  let retryHeader = null;
  if (headers) {
    if (typeof headers.get === 'function') {
      retryHeader = headers.get('retry-after');
    } else if (typeof headers === 'object') {
      retryHeader = headers['retry-after'] || headers['Retry-After'];
    }
  }

  if (retryHeader != null && String(retryHeader).trim() !== '') {
    const raw = String(retryHeader).trim();
    const numericSec = Number(raw);
    if (!Number.isNaN(numericSec) && numericSec >= 0) {
      return Math.round(numericSec * 1000);
    }
    const parsedDate = Date.parse(raw);
    if (!Number.isNaN(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }

  // 2. Gemini / Google RPC RetryInfo or human-readable message ("Please retry in 20.16s" / retryDelay:"20s")
  const msg = typeof source === 'string'
    ? source
    : (source.message || (typeof source.body === 'string' ? source.body : ''));

  if (msg) {
    const delayMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i)
      || msg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
    if (delayMatch) {
      const secs = parseFloat(delayMatch[1]);
      if (!Number.isNaN(secs) && secs >= 0) {
        return Math.round(secs * 1000);
      }
    }
  }

  return null;
}

function extractStatusCode(err) {
  if (!err) return null;
  if (typeof err.status === 'number') return err.status;
  if (typeof err.statusCode === 'number') return err.statusCode;
  if (typeof err.code === 'number') return err.code;
  const msg = String(err.message || '');
  if (/\b429\b|RESOURCE_EXHAUSTED|rate[-_\s]?limit|quota exceeded/i.test(msg)) return 429;
  if (/\b401\b|\b403\b|API_KEY_INVALID|invalid api key|unauthorized/i.test(msg)) return 401;
  const m5xx = msg.match(/\b(500|502|503|504)\b/);
  if (m5xx) return parseInt(m5xx[1], 10);
  return null;
}

function classifyProviderError(err) {
  const status = extractStatusCode(err);
  const msg = String(err?.message || '').toLowerCase();
  const name = String(err?.name || '').toLowerCase();

  if (status === 429) return { type: 'quota_429', retryable: false, status: 429 };
  if (status === 401 || status === 403) return { type: 'auth', retryable: false, status };
  if (name === 'timeouterror' || name === 'aborterror' || msg.includes('timed out') || msg.includes('timeout')) {
    return { type: 'timeout', retryable: true, status: status || 504 };
  }
  if (status && status >= 500) {
    return { type: 'outage_5xx', retryable: true, status };
  }
  if (msg.includes('fetch failed') || msg.includes('econn') || msg.includes('enotfound') || msg.includes('network')) {
    return { type: 'network', retryable: true, status: 503 };
  }
  return { type: 'error', retryable: false, status: status || 500 };
}

function isProviderInCooldown(providerName, now = Date.now()) {
  const state = getProviderState(providerName);
  if (state.cooldownUntil && now < state.cooldownUntil) {
    return true;
  }
  if (state.cooldownUntil && now >= state.cooldownUntil) {
    state.cooldownUntil = 0;
    if (state.status === 'COOLDOWN') {
      state.status = 'FALLBACK';
    }
  }
  return false;
}

function recordBreakerSkip(providerName) {
  const state = getProviderState(providerName);
  state.callsSkippedByBreaker += 1;
}

function recordProviderSuccess(providerName) {
  const state = getProviderState(providerName);
  state.status = 'LIVE';
  state.cooldownUntil = 0;
  state.consecutiveFailures = 0;
  state.lastError = null;
  state.lastErrorType = null;
  state.lastSuccessAt = new Date();
}

function recordProviderFailure(providerName, err, retryAfterMs = null) {
  const state = getProviderState(providerName);
  const info = classifyProviderError(err);
  state.consecutiveFailures += 1;
  state.lastError = String(err?.message || info.type).slice(0, 240);
  state.lastErrorType = info.type;

  const detectedDelay = retryAfterMs ?? parseRetryAfterMs(err);

  if (info.type === 'quota_429') {
    state.rateLimitHits += 1;
    const cooldown = Math.min(Math.max(detectedDelay || DEFAULT_429_COOLDOWN_MS, 5000), 10 * 60 * 1000);
    state.cooldownUntil = Date.now() + cooldown;
    state.status = 'COOLDOWN';
  } else if (info.type === 'auth') {
    state.cooldownUntil = Date.now() + DEFAULT_AUTH_COOLDOWN_MS;
    state.status = 'COOLDOWN';
  } else if (state.consecutiveFailures >= 2 || info.type === 'outage_5xx' || info.type === 'timeout') {
    const cooldown = Math.min(Math.max(detectedDelay || DEFAULT_OUTAGE_COOLDOWN_MS, 5000), 120 * 1000);
    state.cooldownUntil = Date.now() + cooldown;
    state.status = 'COOLDOWN';
  } else {
    state.status = 'FALLBACK';
  }

  return info;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function computeBackoffWithJitter(attempt, baseDelayMs = DEFAULT_BASE_DELAY_MS) {
  const exp = baseDelayMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * Math.max(50, baseDelayMs * 0.5));
  return Math.min(exp + jitter, DEFAULT_MAX_INLINE_WAIT_MS);
}

/**
 * Execute an external provider operation with circuit-breaker checks and bounded retries.
 * HTTP 429 & 401/403 trip the breaker immediately without wasting requests or blocking the caller.
 */
async function executeWithResilience(providerName, operation, options = {}) {
  const {
    maxRetries = DEFAULT_MAX_RETRIES,
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    sleepFn = sleep
  } = options;

  const state = getProviderState(providerName);

  if (isProviderInCooldown(providerName)) {
    state.callsSkippedByBreaker += 1;
    const err = new Error(`${providerName} circuit breaker active until ${new Date(state.cooldownUntil).toISOString()}`);
    err.isCircuitOpen = true;
    err.status = state.lastErrorType === 'quota_429' ? 429 : 503;
    throw err;
  }

  let lastErr = null;
  const totalAttempts = Math.max(1, maxRetries + 1);

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    state.callsAttempted += 1;
    try {
      const result = await operation(attempt);
      recordProviderSuccess(providerName);
      return result;
    } catch (err) {
      lastErr = err;
      const retryAfterMs = parseRetryAfterMs(err);
      const info = classifyProviderError(err);

      // Never retry quota exhaustion (429) or auth failures (401/403)
      if (!info.retryable || attempt >= totalAttempts - 1) {
        recordProviderFailure(providerName, err, retryAfterMs);
        throw err;
      }

      const waitMs = retryAfterMs != null && retryAfterMs <= DEFAULT_MAX_INLINE_WAIT_MS
        ? retryAfterMs
        : computeBackoffWithJitter(attempt, baseDelayMs);

      await sleepFn(waitMs);
    }
  }

  throw lastErr;
}

/**
 * Bounded in-memory TTL cache strictly for public informational answers.
 */
class PublicAnswerCache {
  constructor({ maxEntries = 200, defaultTtlMs = 5 * 60 * 1000 } = {}) {
    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.store = new Map();
  }

  buildKey({ normalizedQuery, lang, dateStr }) {
    const q = String(normalizedQuery || '').toLowerCase().replace(/\s+/g, ' ').trim();
    return `${lang || 'hinglish'}|${dateStr || ''}|${q}`;
  }

  get(key, now = Date.now()) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs, now = Date.now()) {
    if (!key || !value) return;
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs
    });
  }

  clear() {
    this.store.clear();
  }

  size() {
    return this.store.size;
  }
}

const publicAnswerCache = new PublicAnswerCache({
  maxEntries: 250,
  defaultTtlMs: 5 * 60 * 1000
});

function getProviderSnapshots() {
  const out = {};
  for (const [name, s] of providerStates.entries()) {
    isProviderInCooldown(name);
    out[name] = {
      status: s.status,
      cooldownActive: isProviderInCooldown(name),
      cooldownSecondsRemaining: s.cooldownUntil ? Math.max(0, Math.ceil((s.cooldownUntil - Date.now()) / 1000)) : 0,
      lastErrorType: s.lastErrorType,
      lastSuccessAt: s.lastSuccessAt,
      callsAttempted: s.callsAttempted,
      callsSkippedByBreaker: s.callsSkippedByBreaker,
      rateLimitHits: s.rateLimitHits
    };
  }
  return out;
}

function resetAllResilienceState() {
  providerStates.clear();
  publicAnswerCache.clear();
}

module.exports = {
  parseRetryAfterMs,
  extractStatusCode,
  classifyProviderError,
  getProviderState,
  isProviderInCooldown,
  recordBreakerSkip,
  recordProviderSuccess,
  recordProviderFailure,
  executeWithResilience,
  PublicAnswerCache,
  publicAnswerCache,
  getProviderSnapshots,
  resetAllResilienceState
};
