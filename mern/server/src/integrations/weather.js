/**
 * weather.js — OpenWeather Integration Adapter for Mathura.
 *
 * Coordinates: Mathura (27.4924, 77.6737)
 * Caching: 30 minutes in MongoDB via WeatherCache (TTL index 1800s).
 * Timezone: Converts OpenWeather UTC timestamps (`entry.dt`) to Asia/Kolkata (+05:30).
 *
 * Statuses:
 * - LIVE: Key present and successfully fetched / cached valid forecast.
 * - FALLBACK: External API failed or rate-limited; neutral 1.0 multiplier applied.
 * - MISSING_KEY: OPENWEATHER_API_KEY is not set in environment.
 */

const { env } = require('../config/env');
const WeatherCache = require('../models/WeatherCache');
const { executeWithResilience, isProviderInCooldown, recordBreakerSkip } = require('../utils/llmResilience');

const MATHURA_LAT = 27.4924;
const MATHURA_LON = 77.6737;
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
const IST_OFFSET_SEC = 19800; // +05:30 Asia/Kolkata

let currentStatus = 'MISSING_KEY';
let lastSuccessAt = null;
let lastAttemptAt = null;
let lastErrorType = 'NONE';
let lastErrorMessage = null;
let nextRefreshAt = null;

function isPlaceholderKey(val) {
  const clean = (val || '').trim();
  return !clean || clean.toLowerCase().startsWith('your_') || clean.toLowerCase().startsWith('paste_');
}

function getApiKey() {
  const raw = process.env.OPENWEATHER_API_KEY || '';
  return isPlaceholderKey(raw) ? '' : String(raw).trim();
}

function resetIntegrationState() {
  const hasKey = Boolean(getApiKey());
  currentStatus = hasKey ? 'FALLBACK' : 'MISSING_KEY';
  lastSuccessAt = null;
  lastAttemptAt = null;
  lastErrorType = hasKey ? 'NONE' : 'MISSING_KEY';
  lastErrorMessage = hasKey ? null : 'OPENWEATHER_API_KEY is not configured.';
  nextRefreshAt = null;
}

resetIntegrationState();

function status() {
  if (!getApiKey()) {
    return 'MISSING_KEY';
  }
  return currentStatus;
}

function getLastSuccessAt() {
  return lastSuccessAt;
}

function classifyWeatherError(err) {
  const httpStatus = err?.status;
  const msg = String(err?.message || '').toLowerCase();
  if (httpStatus === 429) {
    return { errorType: 'RATE_LIMITED', errorMessage: 'OpenWeather API rate limit exceeded (HTTP 429).' };
  }
  if (httpStatus === 401 || httpStatus === 403) {
    if (msg.includes('expired') || msg.includes('blocked') || httpStatus === 403) {
      return { errorType: 'EXPIRED_KEY', errorMessage: `OpenWeather API key expired or restricted (HTTP ${httpStatus}).` };
    }
    return { errorType: 'INVALID_KEY', errorMessage: `OpenWeather API rejected key (HTTP ${httpStatus}).` };
  }
  return {
    errorType: 'NETWORK_ERROR',
    errorMessage: err?.message || 'Unable to reach OpenWeather API.'
  };
}

/**
 * Convert an OpenWeather forecast entry into Asia/Kolkata dateStr & hour.
 * - Uses numeric UTC epoch `entry.dt` when available (standard OpenWeather response).
 * - Preserves direct parsing when `dt` is omitted in legacy unit-test mocks.
 */
function toKolkataWeatherTimestamp(entry) {
  if (!entry) return null;

  if (typeof entry.dt === 'number' && Number.isFinite(entry.dt)) {
    const ist = new Date((entry.dt + IST_OFFSET_SEC) * 1000);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    return {
      dateStr: `${y}-${m}-${d}`,
      hour: ist.getUTCHours(),
      convertedToIst: true
    };
  }

  if (typeof entry.dt_txt === 'string') {
    const raw = entry.dt_txt.trim();
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) {
        const ist = new Date(parsed.getTime() + IST_OFFSET_SEC * 1000);
        const y = ist.getUTCFullYear();
        const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
        const d = String(ist.getUTCDate()).padStart(2, '0');
        return {
          dateStr: `${y}-${m}-${d}`,
          hour: ist.getUTCHours(),
          convertedToIst: true
        };
      }
    }
    const [datePart, timePart] = raw.split(/\s+/);
    if (datePart && timePart) {
      return {
        dateStr: datePart,
        hour: parseInt(timePart.split(':')[0], 10),
        convertedToIst: false
      };
    }
  }

  return null;
}

/**
 * Return forecast entries matching `dateStr` in Asia/Kolkata.
 */
function getForecastRowsForKolkataDate(forecastData, dateStr, { darshanHoursOnly = false } = {}) {
  if (!forecastData || !Array.isArray(forecastData.list) || !dateStr) {
    return [];
  }

  return forecastData.list.filter(entry => {
    const ts = toKolkataWeatherTimestamp(entry);
    if (!ts || ts.dateStr !== dateStr) return false;
    if (!darshanHoursOnly) return true;
    return ts.hour >= 5 && ts.hour <= 21;
  });
}

/**
 * Fetch 5-day / 3-hour forecast for Mathura.
 * Checks Mongo WeatherCache first before making external API calls.
 */
async function fetchWeather() {
  const key = getApiKey();

  if (!key) {
    currentStatus = 'MISSING_KEY';
    lastErrorType = 'MISSING_KEY';
    lastErrorMessage = 'OPENWEATHER_API_KEY is not configured.';
    return {
      status: 'MISSING_KEY',
      source: 'fallback',
      errorType: 'MISSING_KEY',
      errorMessage: lastErrorMessage,
      multiplier: 1.0,
      data: null,
      message: 'OPENWEATHER_API_KEY is missing. Using neutral weather multiplier (1.0).'
    };
  }

  // 1. Check MongoDB cache (30-min TTL)
  try {
    const cached = await WeatherCache.findOne({ cacheKey: 'mathura_forecast' }).lean();
    if (cached && cached.data) {
      const cachedAt = cached.createdAt ? new Date(cached.createdAt) : new Date();
      if (Date.now() - cachedAt.getTime() < WEATHER_CACHE_TTL_MS) {
        currentStatus = 'LIVE';
        lastSuccessAt = cachedAt;
        lastErrorType = 'NONE';
        lastErrorMessage = null;
        nextRefreshAt = new Date(cachedAt.getTime() + WEATHER_CACHE_TTL_MS);
        return {
          status: 'LIVE',
          source: 'cache',
          errorType: 'NONE',
          data: cached.data,
          cachedAt,
          nextScheduledRefresh: nextRefreshAt
        };
      }
    }
  } catch (dbErr) {
    console.warn('[weather integration] Mongo cache lookup error:', dbErr.message);
  }

  if (isProviderInCooldown('openweather')) {
    recordBreakerSkip('openweather');
    currentStatus = 'FALLBACK';
    return {
      status: 'FALLBACK',
      source: 'cooldown_fallback',
      errorType: lastErrorType,
      errorMessage: lastErrorMessage,
      multiplier: 1.0,
      data: null
    };
  }

  lastAttemptAt = new Date();

  // 2. Fetch from OpenWeather API with bounded resilience
  try {
    const data = await executeWithResilience('openweather', async () => {
      const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${MATHURA_LAT}&lon=${MATHURA_LON}&appid=${encodeURIComponent(key)}&units=metric`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });

      if (!res.ok) {
        const err = new Error(`OpenWeather HTTP ${res.status}`);
        err.status = res.status;
        err.headers = res.headers;
        throw err;
      }

      const json = await res.json();
      if (!json || !Array.isArray(json.list)) {
        const err = new Error('OpenWeather returned unexpected response payload.');
        err.status = 502;
        throw err;
      }
      return json;
    }, { maxRetries: 1, baseDelayMs: 300 });

    const now = new Date();
    lastSuccessAt = now;
    currentStatus = 'LIVE';
    lastErrorType = 'NONE';
    lastErrorMessage = null;
    nextRefreshAt = new Date(now.getTime() + WEATHER_CACHE_TTL_MS);

    try {
      await WeatherCache.findOneAndUpdate(
        { cacheKey: 'mathura_forecast' },
        { cacheKey: 'mathura_forecast', data, createdAt: now },
        { upsert: true, new: true }
      );
    } catch (saveErr) {
      console.warn('[weather integration] Failed to save to WeatherCache:', saveErr.message);
    }

    return {
      status: 'LIVE',
      source: 'live',
      errorType: 'NONE',
      data,
      cachedAt: now,
      nextScheduledRefresh: nextRefreshAt
    };
  } catch (fetchErr) {
    const classified = classifyWeatherError(fetchErr);
    lastErrorType = classified.errorType;
    lastErrorMessage = classified.errorMessage;
    nextRefreshAt = new Date(Date.now() + 5 * 60 * 1000);
    console.warn(`[weather integration] ${classified.errorMessage} Using neutral fallback (1.0).`);
    currentStatus = 'FALLBACK';
    return {
      status: 'FALLBACK',
      source: 'fallback',
      errorType: classified.errorType,
      errorMessage: classified.errorMessage,
      multiplier: 1.0,
      data: null
    };
  }
}

/**
 * Evaluate weather multiplier and clear metadata distinguishing live forecast vs neutral estimate.
 */
function getWeatherAssessment(dateStr, forecastData, weatherResultMeta = null) {
  if (!forecastData || !Array.isArray(forecastData.list)) {
    return {
      multiplier: 1.0,
      availableInForecastWindow: false,
      source: 'unavailable',
      reason: 'Weather forecast unavailable (neutral 1.0x)'
    };
  }

  const rows = getForecastRowsForKolkataDate(forecastData, dateStr, { darshanHoursOnly: true });

  if (!rows.length) {
    // Check if forecastData covers other dates -> date is beyond the 5-day OpenWeather window
    return {
      multiplier: 1.0,
      availableInForecastWindow: false,
      source: 'neutral_estimate',
      reason: 'Beyond 5-day live OpenWeather window (neutral 1.0x)'
    };
  }

  const avgPop = rows.reduce((sum, e) => sum + (e.pop || 0), 0) / rows.length;
  const maxPop = Math.max(...rows.map(e => e.pop || 0), 0);
  const avgTemp = rows.reduce((sum, e) => sum + (e.main?.temp ?? 25), 0) / rows.length;

  let rainMult = 1.0;
  if (avgPop > 0.7) {
    rainMult = 0.65;
  } else if (avgPop > 0.3) {
    rainMult = 0.85;
  }

  const heatMult = avgTemp > 36 ? 0.9 : 1.0;
  const multiplier = Number((rainMult * heatMult).toFixed(2));

  const src = weatherResultMeta?.source === 'cache' ? 'cache' : 'live';
  const tags = [];
  if (rainMult < 1.0) tags.push(`rain chance ${Math.round(avgPop * 100)}%`);
  if (heatMult < 1.0) tags.push(`high heat ${avgTemp.toFixed(1)}°C`);
  const summaryDetail = tags.length > 0 ? tags.join(', ') : `${avgTemp.toFixed(1)}°C`;

  return {
    multiplier,
    availableInForecastWindow: true,
    source: src,
    avgTempC: Number(avgTemp.toFixed(1)),
    maxPop: Number(maxPop.toFixed(2)),
    reason: `${src === 'cache' ? 'Cached' : 'Live'} Mathura forecast (${summaryDetail}, ${multiplier}x)`
  };
}

/**
 * Calculate numeric weather multiplier for crowd prediction (preserved pure API):
 * - Rain (>70% avg pop -> 0.65, >30% avg pop -> 0.85)
 * - Heat (>36 C avg temp -> 0.90)
 */
function getWeatherMultiplier(dateStr, forecastData) {
  return getWeatherAssessment(dateStr, forecastData).multiplier;
}

async function getHealthStatus() {
  let cacheDoc = null;
  try {
    cacheDoc = await WeatherCache.findOne({ cacheKey: 'mathura_forecast' }).lean();
  } catch {
    cacheDoc = null;
  }

  const cachedAt = cacheDoc?.createdAt ? new Date(cacheDoc.createdAt) : null;
  const cacheFresh = cachedAt && (Date.now() - cachedAt.getTime() < WEATHER_CACHE_TTL_MS);
  const effectiveLastSuccess = lastSuccessAt || cachedAt || null;
  const effectiveNextRefresh = nextRefreshAt || (cachedAt ? new Date(cachedAt.getTime() + WEATHER_CACHE_TTL_MS) : new Date(Date.now() + WEATHER_CACHE_TTL_MS));

  return {
    status: status(),
    errorType: !getApiKey() ? 'MISSING_KEY' : lastErrorType,
    errorMessage: !getApiKey() ? 'OPENWEATHER_API_KEY is not configured.' : lastErrorMessage,
    lastSuccessAt: effectiveLastSuccess,
    lastAttemptAt,
    nextScheduledRefresh: effectiveNextRefresh,
    cached: Boolean(cacheFresh),
    forecastWindowDays: 5,
    coordinates: { lat: MATHURA_LAT, lon: MATHURA_LON },
    cacheTTL: '30 minutes (MongoDB TTL index)'
  };
}

module.exports = {
  fetch: fetchWeather,
  status,
  getLastSuccessAt,
  getHealthStatus,
  getWeatherMultiplier,
  getWeatherAssessment,
  getForecastRowsForKolkataDate,
  toKolkataWeatherTimestamp,
  resetIntegrationState,
  MATHURA_LAT,
  MATHURA_LON,
  WEATHER_CACHE_TTL_MS
};
