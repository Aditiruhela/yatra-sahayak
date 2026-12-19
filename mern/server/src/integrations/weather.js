/**
 * weather.js — OpenWeather Integration Adapter for Mathura.
 *
 * Coordinates: Mathura (27.4924, 77.6737)
 * Caching: 30 minutes in MongoDB via WeatherCache (TTL index 1800s).
 *
 * Statuses:
 * - LIVE: Key present and successfully fetched recent forecast.
 * - FALLBACK: External API failed or error occurred; neutral 1.0 multiplier applied.
 * - MISSING_KEY: OPENWEATHER_API_KEY is not set in environment.
 */

const { env } = require('../config/env');
const WeatherCache = require('../models/WeatherCache');
const { executeWithResilience, isProviderInCooldown, recordBreakerSkip } = require('../utils/llmResilience');

const MATHURA_LAT = 27.4924;
const MATHURA_LON = 77.6737;

let currentStatus = env.OPENWEATHER_API_KEY ? 'FALLBACK' : 'MISSING_KEY';
let lastSuccessAt = null;

function getApiKey() {
  if (process.env.OPENWEATHER_API_KEY !== undefined) {
    return process.env.OPENWEATHER_API_KEY;
  }
  return env.OPENWEATHER_API_KEY || '';
}

function status() {
  const key = getApiKey();
  if (!key || !key.trim()) {
    return 'MISSING_KEY';
  }
  return currentStatus;
}

function getLastSuccessAt() {
  return lastSuccessAt;
}

/**
 * Fetch 5-day / 3-hour forecast for Mathura.
 * Checks Mongo WeatherCache first before making external API calls.
 */
async function fetchWeather() {
  const key = getApiKey();

  if (!key || !key.trim()) {
    currentStatus = 'MISSING_KEY';
    return {
      status: 'MISSING_KEY',
      source: 'fallback',
      multiplier: 1.0,
      data: null,
      message: 'OPENWEATHER_API_KEY is missing. Using neutral weather multiplier (1.0).'
    };
  }

  // 1. Check MongoDB cache (30-min TTL)
  try {
    const cached = await WeatherCache.findOne({ cacheKey: 'mathura_forecast' });
    if (cached && cached.data) {
      currentStatus = 'LIVE';
      return {
        status: 'LIVE',
        source: 'cache',
        data: cached.data,
        cachedAt: cached.createdAt
      };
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
      multiplier: 1.0,
      data: null
    };
  }

  // 2. Fetch from OpenWeather API with bounded resilience
  try {
    const data = await executeWithResilience('openweather', async () => {
      const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${MATHURA_LAT}&lon=${MATHURA_LON}&appid=${key}&units=metric`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });

      if (!res.ok) {
        const err = new Error(`OpenWeather HTTP ${res.status}`);
        err.status = res.status;
        err.headers = res.headers;
        throw err;
      }

      return await res.json();
    }, { maxRetries: 1, baseDelayMs: 300 });

    lastSuccessAt = new Date();
    currentStatus = 'LIVE';

    // 3. Upsert into Mongo cache
    try {
      await WeatherCache.findOneAndUpdate(
        { cacheKey: 'mathura_forecast' },
        { cacheKey: 'mathura_forecast', data, createdAt: new Date() },
        { upsert: true, new: true }
      );
    } catch (saveErr) {
      console.warn('[weather integration] Failed to save to WeatherCache:', saveErr.message);
    }

    return {
      status: 'LIVE',
      source: 'live',
      data
    };
  } catch (fetchErr) {
    console.warn('[weather integration] Weather API request failed, using neutral fallback (1.0):', fetchErr.message);
    currentStatus = 'FALLBACK';
    return {
      status: 'FALLBACK',
      source: 'fallback',
      multiplier: 1.0,
      data: null
    };
  }
}

/**
 * Calculate weather multiplier for crowd prediction:
 * - Rain (>70% pop -> 0.65, >30% pop -> 0.85)
 * - Heat (>36 C -> 0.90)
 */
function getWeatherMultiplier(dateStr, forecastData) {
  if (!forecastData || !Array.isArray(forecastData.list)) {
    return 1.0;
  }

  const rows = forecastData.list.filter(e => {
    if (!e.dt_txt) return false;
    const [d, t] = e.dt_txt.split(' ');
    const h = parseInt(t.split(':')[0], 10);
    return d === dateStr && ((h >= 6 && h <= 11) || (h >= 15 && h <= 21));
  });

  if (!rows.length) return 1.0;

  const avgPop = rows.reduce((sum, e) => sum + (e.pop || 0), 0) / rows.length;
  const avgTemp = rows.reduce((sum, e) => sum + (e.main?.temp || 25), 0) / rows.length;

  let rainMult = 1.0;
  if (avgPop > 0.7) {
    rainMult = 0.65;
  } else if (avgPop > 0.3) {
    rainMult = 0.85;
  }

  const heatMult = avgTemp > 36 ? 0.9 : 1.0;
  return Number((rainMult * heatMult).toFixed(2));
}

module.exports = {
  fetch: fetchWeather,
  status,
  getLastSuccessAt,
  getWeatherMultiplier,
  MATHURA_LAT,
  MATHURA_LON
};
