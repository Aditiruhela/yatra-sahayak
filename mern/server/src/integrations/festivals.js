/**
 * festivals.js — Panchang Festival Calendar Integration.
 *
 * Provider: ShubhAI Panchang API (https://shubh.live/api/v1/panchang/festivals)
 *
 * Quota Rules (from INTEGRATION_NOTES.md):
 * - Key returned HTTP 401 (invalid/inactive key) during Phase 0 discovery.
 * - Defaults to FALLBACK with cached/seeded festival dates stored in MongoDB.
 * - Admin manual refresh has 1-hour cooldown.
 * - POST /api/internal/festival-sync protected by secret header for cron-job.org / GitHub Actions.
 *
 * Statuses:
 * - LIVE: Successfully synced with live Panchang provider.
 * - FALLBACK: Using cached Mongo dates (401 or network offline).
 * - MISSING_KEY: FESTIVAL_API_KEY is not configured in environment.
 */

const { env } = require('../config/env');
const Festival = require('../models/Festival');
const Config = require('../models/Config');
const { invalidateFestivalCache } = require('../services/slotsEngine');

const LAT = 27.4924;
const LON = 77.6737;

function isMissingOrPlaceholderKey(val) {
  const clean = (val || '').trim();
  return !clean || clean.toLowerCase().startsWith('your_') || clean.toLowerCase().startsWith('paste_');
}

function getEffectiveFestivalKey(overrideKey) {
  const candidate = overrideKey !== undefined ? overrideKey : process.env.FESTIVAL_API_KEY;
  return isMissingOrPlaceholderKey(candidate) ? '' : String(candidate).trim();
}

let currentStatus = getEffectiveFestivalKey() ? 'FALLBACK' : 'MISSING_KEY';
let lastSuccessAt = null;
let lastSyncAttempt = 0;
const ADMIN_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour cooldown

function status() {
  if (!getEffectiveFestivalKey()) {
    return 'MISSING_KEY';
  }
  return currentStatus;
}

function getLastSuccessAt() {
  return lastSuccessAt;
}

/**
 * Fetch all festival dates for a given year.
 */
async function fetchFestivals(year = new Date().getFullYear()) {
  try {
    const festDoc = await Festival.findOne({ year: Number(year) });
    if (festDoc && festDoc.dates && festDoc.dates.length > 0) {
      return {
        status: status(),
        year: Number(year),
        dates: festDoc.dates,
        count: festDoc.dates.length
      };
    }

    // Fallback to Config collection (migrated from Firestore)
    const configDoc = await Config.findOne({ key: 'festivals' });
    const dates = configDoc?.value?.dates || [];
    return {
      status: status(),
      year: Number(year),
      dates,
      count: dates.length
    };
  } catch (err) {
    console.error('[festivals integration] Error reading festival dates:', err);
    return {
      status: 'FALLBACK',
      year: Number(year),
      dates: [],
      count: 0
    };
  }
}

/**
 * Synchronize festival dates with Panchang provider or fallback.
 */
async function syncFestivals({ apiKey, year, mockResponse, force = false } = {}) {
  const currentYear = Number(year || new Date().getFullYear());
  const key = getEffectiveFestivalKey(apiKey);

  // Rate-limit check for manual non-forced admin syncs (1-hour cooldown)
  const now = Date.now();
  if (!force && lastSyncAttempt && (now - lastSyncAttempt < ADMIN_COOLDOWN_MS)) {
    const remainingMins = Math.ceil((ADMIN_COOLDOWN_MS - (now - lastSyncAttempt)) / 60000);
    console.log(`[festivals integration] Cooldown active (${remainingMins} mins remaining). Serving cached dates.`);
    return fetchFestivals(currentYear);
  }
  lastSyncAttempt = now;

  let datesToStore = [];

  if (mockResponse) {
    datesToStore = (mockResponse.festivals || []).map(f => f.date || f);
    currentStatus = 'LIVE';
    lastSuccessAt = new Date();
  } else if (!key || !key.trim()) {
    currentStatus = 'MISSING_KEY';
    console.warn('[festivals integration] FESTIVAL_API_KEY missing. Preserving cached festival dates.');
    return fetchFestivals(currentYear);
  } else {
    try {
      const url = `https://shubh.live/api/v1/panchang/festivals?lat=${LAT}&lon=${LON}&year=${currentYear}`;
      const res = await fetch(url, {
        headers: { 'X-API-Key': key },
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        // Recorded 401 from Phase 0 discovery
        currentStatus = 'FALLBACK';
        console.warn(`[festivals integration] ShubhAI Panchang API returned HTTP ${res.status}. Falling back to cached Mongo dates.`);
        return fetchFestivals(currentYear);
      }

      const data = await res.json();
      const rawList = data.festivals || [];
      datesToStore = rawList.map(item => item.date || item);
      currentStatus = 'LIVE';
      lastSuccessAt = new Date();
    } catch (err) {
      currentStatus = 'FALLBACK';
      console.warn('[festivals integration] Live sync failed:', err.message);
      return fetchFestivals(currentYear);
    }
  }

  // Validate dates (YYYY-MM-DD)
  const validDates = Array.from(new Set(
    datesToStore.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
  )).sort();

  if (validDates.length > 0) {
    // Store in Festival model
    await Festival.findOneAndUpdate(
      { year: currentYear },
      { year: currentYear, dates: validDates, updatedAt: new Date() },
      { upsert: true, new: true }
    );

    // Also update Config model for backward compatibility
    await Config.findOneAndUpdate(
      { key: 'festivals' },
      { key: 'festivals', value: { year: currentYear, dates: validDates }, updatedAt: new Date() },
      { upsert: true, new: true }
    );

    invalidateFestivalCache();
  }

  return {
    status: currentStatus,
    year: currentYear,
    dates: validDates,
    count: validDates.length,
    lastSuccessAt
  };
}

/**
 * Admin manual addition of festival date.
 */
async function addFestivalDate(dateStr, year = 2026) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error('Invalid date format. Expected YYYY-MM-DD.');
  }

  const currentYear = Number(year);
  await Festival.findOneAndUpdate(
    { year: currentYear },
    { $addToSet: { dates: dateStr }, $set: { updatedAt: new Date() } },
    { upsert: true, new: true }
  );

  invalidateFestivalCache();
  return fetchFestivals(currentYear);
}

/**
 * Admin manual removal of festival date.
 */
async function removeFestivalDate(dateStr, year = 2026) {
  const currentYear = Number(year);
  await Festival.findOneAndUpdate(
    { year: currentYear },
    { $pull: { dates: dateStr }, $set: { updatedAt: new Date() } }
  );

  invalidateFestivalCache();
  return fetchFestivals(currentYear);
}

module.exports = {
  fetch: fetchFestivals,
  status,
  getLastSuccessAt,
  syncFestivals,
  addFestivalDate,
  removeFestivalDate
};
