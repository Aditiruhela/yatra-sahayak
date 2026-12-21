/**
 * panchangService.js — Unified delegating facade for Panchang festival synchronization.
 *
 * Delegates directly to `integrations/festivals.js` so there is a single source of truth
 * in MongoDB's `Festival` collection (preserving per-year records across rollovers).
 */

const festivalsIntegration = require('../integrations/festivals');
const mathuraPanchangEngine = require('./mathuraPanchangEngine');

async function syncFestivals({ apiKey, year, years, mockResponse, force = false } = {}) {
  return festivalsIntegration.syncFestivals({
    apiKey,
    year,
    years,
    mockResponse,
    force,
    seedBaselineOnFailure: true
  });
}

module.exports = {
  syncFestivals,
  syncCurrentAndUpcomingYears: festivalsIntegration.syncCurrentAndUpcomingYears,
  calculateFestivalsForYear: mathuraPanchangEngine.calculateFestivalsForYear,
  isYearSupportedOffline: mathuraPanchangEngine.isYearSupportedOffline,
  BASELINE_FESTIVALS: festivalsIntegration.BASELINE_FESTIVALS,
  VERIFIED_FESTIVAL_BASELINES: festivalsIntegration.VERIFIED_FESTIVAL_BASELINES
};
