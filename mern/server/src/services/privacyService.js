/**
 * privacyService.js — Differential Privacy using Laplace Mechanism.
 *
 * Mathematical Guarantee:
 * Adds noise drawn from Laplace(0, b) where b = sensitivity / epsilon.
 * Sensitivity Δf = 1 (or max members 15).
 * - epsilon = 1: High privacy, larger noise variance (2 * b^2)
 * - epsilon = 5: Low privacy, smaller noise variance
 *
 * Public endpoints NEVER return true count; only noisy values.
 */

const crypto = require('crypto');
const Slot = require('../models/Slot');
const Family = require('../models/Family');

const DEFAULT_EPSILON = 1.0;

/**
 * Adds Laplace noise to trueValue to satisfy differential privacy.
 * Uses a cryptographically secure random source (crypto.randomInt) bounded inside (-0.5, 0.5)
 * so log(1 - 2|u|) never evaluates to log(0).
 * Never returns trueValue: invalid/non-positive epsilons fall back to DEFAULT_EPSILON.
 */
function addLaplaceNoise(trueValue, epsilon = 1.0, sensitivity = 1.0) {
  let eps = Number(epsilon);
  // Fail-closed guard: non-finite or <= 0 epsilon falls back to DEFAULT_EPSILON (1.0)
  if (!Number.isFinite(eps) || eps <= 0) {
    console.warn(`[privacyService] Non-finite or non-positive epsilon "${epsilon}". Falling back to DEFAULT_EPSILON = ${DEFAULT_EPSILON}.`);
    eps = DEFAULT_EPSILON;
  }

  const b = sensitivity / eps;
  // Secure random source: u strictly in (-0.5, 0.5)
  const u = crypto.randomInt(1, 2 ** 48) / 2 ** 48 - 0.5;
  const noise = -b * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
  return Math.max(0, Math.round(trueValue + noise));
}

// In-memory cache for windowed release counts.
// Note: Cache is per-process (resets on restart, not shared across instances).
const releaseCache = new Map();

/**
 * Windowed release count: returns one noisy value per (slotKey, epsilon, time window).
 * Window length is read from PRIVACY_RELEASE_WINDOW_MS env (default 300000ms = 5 minutes).
 * Caches noisy output in memory: limits repeated-query averaging within one release window; privacy budget still composes across windows.
 */
function releaseCount(slotKey, trueValue, epsilon = 1.0) {
  const windowMs = parseInt(process.env.PRIVACY_RELEASE_WINDOW_MS, 10) || 300000;
  const now = Date.now();
  const currentWindowIndex = Math.floor(now / windowMs);

  // Evict entries from older windows to avoid unbounded memory leak
  for (const [key] of releaseCache) {
    const parts = key.split(':');
    const entryWindowIndex = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(entryWindowIndex) && entryWindowIndex < currentWindowIndex) {
      releaseCache.delete(key);
    }
  }

  const cacheKey = `${slotKey}:${epsilon}:${currentWindowIndex}`;
  if (releaseCache.has(cacheKey)) {
    return releaseCache.get(cacheKey);
  }

  // Calculate new noisy count and cache only the noisy value (never trueValue)
  const noisyValue = addLaplaceNoise(trueValue, epsilon, 1.0);
  releaseCache.set(cacheKey, noisyValue);
  return noisyValue;
}

async function getTotalBookingsForDate(dateStr) {
  const slots = await Slot.find({ date: dateStr });
  if (slots.length > 0) {
    return slots.reduce((sum, s) => sum + (s.bookedCount || 0) + (s.counterBookedCount || 0), 0);
  }
  // If no slots exist yet for date, check confirmed families
  const families = await Family.find({ 'bookings.visitDate': dateStr });
  let count = 0;
  for (const f of families) {
    for (const b of f.bookings) {
      if (b.visitDate === dateStr && b.status === 'confirmed') {
        count += (f.members || []).length;
      }
    }
  }
  return count;
}

module.exports = {
  addLaplaceNoise,
  releaseCount,
  getTotalBookingsForDate,
  DEFAULT_EPSILON
};
