/**
 * festivals.js — Unified Panchang Festival Calendar Integration & Year-Aware Store.
 *
 * Design:
 * - Stores verified Mathura / Braj festival dates per year in MongoDB `Festival` collection
 *   without cross-year overwrites.
 * - Distinguishes major Shri Krishna Janmabhoomi / Mathura temple crowd events (`major`)
 *   from moderate observances (`moderate`) and general Panchang calendar dates (`observance`).
 * - Keeps extended opening hours (`extendedHours`, 7 AM - 2 AM next day) and special slot
 *   capacities (`slotCapacity`) independently configurable from festival calendar membership.
 * - Preserves Admin-created, Admin-edited, and Admin-removed dates across future external API syncs.
 * - Classifies API failures separately:
 *   MISSING_KEY | INVALID_KEY | EXPIRED_KEY | RATE_LIMITED | INVALID_RESPONSE | NETWORK_ERROR
 * - Never fabricates religious festival dates for unverified future years.
 */

const { env } = require('../config/env');
const Festival = require('../models/Festival');
const Config = require('../models/Config');

const LAT = 27.4924;
const LON = 77.6737;
const ADMIN_COOLDOWN_MS = 60 * 60 * 1000;
const AUTH_ERROR_COOLDOWN_MS = 6 * 60 * 60 * 1000;

// Verified 2026 dates (ShubhAI Panchang + Mathura Drik Panchang IST)
// `crowdImpact`: 'major' (5.0x + +/-3d decay) | 'moderate' (1.85x) | 'observance' (1.18x)
// `extendedHours`: true only for Shri Krishna Janmabhoomi extended late-night darshan (7 AM - 2 AM)
// `slotCapacity`: nullable custom capacity (defaults to 784 if extendedHours else 370)
const VERIFIED_2026_FESTIVALS = [
  { date: '2026-01-14', name: 'Makar Sankranti / Shattila Ekadashi', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-01-23', name: 'Vasant Panchami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-01-25', name: 'Ratha Saptami', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-01-26', name: 'Bhishma Ashtami', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-02-01', name: 'Magha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-02-15', name: 'Maha Shivaratri', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-03-03', name: 'Holika Dahan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-03-04', name: 'Holi / Dhulandi (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-03-19', name: 'Chaitra Navratri / Ugadi', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-03-26', name: 'Ram Navami', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-03-31', name: 'Mahavir Jayanti', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-04-02', name: 'Hanuman Jayanti / Chaitra Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-04-19', name: 'Akshaya Tritiya', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-04-25', name: 'Ganga Saptami', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-04-30', name: 'Narasimha Jayanti', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-05-01', name: 'Vaishakha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-05-25', name: 'Ganga Dussehra', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-07-16', name: 'Ratha Yatra / Dakshinayana', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-07-29', name: 'Guru Purnima', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-08-15', name: 'Hariyali Teej / Independence Day', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-08-17', name: 'Nag Panchami', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-08-28', name: 'Raksha Bandhan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-09-04', name: 'Shri Krishna Janmashtami', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-09-14', name: 'Ganesh Chaturthi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-09-15', name: 'Rishi Panchami', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-09-19', name: 'Radhashtami (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-09-25', name: 'Anant Chaturdashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-10-11', name: 'Sharad Navratri Ghatasthapana', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-10-19', name: 'Durga Ashtami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-10-20', name: 'Dussehra / Vijayadashami', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-10-25', name: 'Sharad Purnima (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-10-29', name: 'Karwa Chauth', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-11-06', name: 'Dhanteras', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-11-08', name: 'Diwali / Deepawali', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-11-10', name: 'Govardhan Puja / Annakut (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-11-11', name: 'Bhai Dooj / Yam Dwitiya (Mathura)', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-11-15', name: 'Chhath Puja', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-11-20', name: 'Devutthana / Prabodhini Ekadashi (Mathura)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-11-21', name: 'Tulsi Vivah', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-11-24', name: 'Dev Deepawali / Kartik Purnima', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2026-12-04', name: 'Utpanna Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2026-12-14', name: 'Vivah Panchami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2026-12-20', name: 'Mokshada Ekadashi & Gita Jayanti', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-12-23', name: 'Margashirsha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null }
];

// Verified 2027 dates (Drik Panchang Vaishnava / Braj calculations for Mathura IST)
const VERIFIED_2027_FESTIVALS = [
  { date: '2027-01-03', name: 'Saphala Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-01-15', name: 'Makar Sankranti', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-01-19', name: 'Pausha Putrada Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-01-22', name: 'Pausha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-01-25', name: 'Sakat Chauth', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-02-02', name: 'Shattila Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-02-11', name: 'Vasant Panchami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-02-17', name: 'Jaya Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-02-20', name: 'Magha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-03-03', name: 'Vijaya Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-03-06', name: 'Maha Shivaratri', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-03-19', name: 'Amalaki / Rangbhari Ekadashi (Vaishnava)', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-03-21', name: 'Holika Dahan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-03-22', name: 'Holi / Dhulandi (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-04-02', name: 'Papmochani Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-04-07', name: 'Chaitra Navratri Starts', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-04-14', name: 'Durga Ashtami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-04-15', name: 'Ram Navami', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-04-17', name: 'Kamada Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-04-20', name: 'Hanuman Jayanti', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-05-02', name: 'Varuthini Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-05-09', name: 'Akshaya Tritiya', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-05-16', name: 'Mohini Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-05-31', name: 'Apara Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-06-14', name: 'Nirjala Ekadashi', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-06-30', name: 'Yogini Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-07-14', name: 'Devshayani Ekadashi', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-07-18', name: 'Guru Purnima', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-07-30', name: 'Kamika Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-08-13', name: 'Shravana Putrada Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-08-17', name: 'Raksha Bandhan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-08-24', name: 'Smarta Janmashtami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-08-25', name: 'Shri Krishna Janmashtami (Mathura / Vaishnava)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-08-26', name: 'Nandotsav', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-08-28', name: 'Aja Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-09-04', name: 'Ganesh Chaturthi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-09-08', name: 'Radhashtami (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-09-11', name: 'Parsva / Jayanti Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-09-27', name: 'Indira Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-09-30', name: 'Sharad Navratri Starts', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-10-07', name: 'Durga Ashtami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-10-09', name: 'Dussehra / Vijayadashami', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-10-11', name: 'Pasaankusha Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-10-14', name: 'Sharad Purnima (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-10-26', name: 'Rama Ekadashi (Vaishnava)', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-10-27', name: 'Dhanteras', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-10-29', name: 'Diwali / Deepawali', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-10-30', name: 'Govardhan Puja / Annakut (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-10-31', name: 'Bhai Dooj / Yam Dwitiya (Mathura)', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-11-04', name: 'Chhath Puja', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-11-10', name: 'Devutthana / Prabodhini Ekadashi (Mathura)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-11-11', name: 'Tulsi Vivah', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-11-13', name: 'Dev Deepawali', crowdImpact: 'major', extendedHours: true, slotCapacity: 784 },
  { date: '2027-11-14', name: 'Kartik Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-11-24', name: 'Utpanna Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
  { date: '2027-12-09', name: 'Mokshada Ekadashi & Gita Jayanti', crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2027-12-13', name: 'Margashirsha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
  { date: '2027-12-23', name: 'Saphala Ekadashi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null }
];

const VERIFIED_FESTIVAL_BASELINES = {
  2026: VERIFIED_2026_FESTIVALS,
  2027: VERIFIED_2027_FESTIVALS
};

const BASELINE_FESTIVALS = VERIFIED_2026_FESTIVALS.map(f => f.date);

// Runtime health state
let currentStatus = 'MISSING_KEY';
let lastSuccessAt = null;
let lastAttemptAt = null;
let lastErrorType = 'NONE';
let lastErrorMessage = null;
let nextRefreshAt = null;
let lastCheckedKeyFingerprint = '';
const syncCooldownByYear = new Map();
const inflightSyncByYear = new Map();
const cacheListeners = new Set();

function registerCacheInvalidator(fn) {
  if (typeof fn === 'function') cacheListeners.add(fn);
}

function notifyCacheInvalidation() {
  for (const fn of cacheListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

function getCurrentKolkataYear() {
  const now = new Date();
  const ist = new Date(now.getTime() + 19800 * 1000);
  return ist.getUTCFullYear();
}

function isMissingOrPlaceholderKey(val) {
  const clean = (val || '').trim();
  return !clean || clean.toLowerCase().startsWith('your_') || clean.toLowerCase().startsWith('paste_');
}

function getEffectiveFestivalKey(overrideKey) {
  const candidate = overrideKey !== undefined ? overrideKey : (process.env.FESTIVAL_API_KEY || '');
  return isMissingOrPlaceholderKey(candidate) ? '' : String(candidate).trim();
}

function resetIntegrationState() {
  currentStatus = getEffectiveFestivalKey() ? 'FALLBACK' : 'MISSING_KEY';
  lastSuccessAt = null;
  lastAttemptAt = null;
  lastErrorType = getEffectiveFestivalKey() ? 'NONE' : 'MISSING_KEY';
  lastErrorMessage = getEffectiveFestivalKey() ? null : 'FESTIVAL_API_KEY is not configured.';
  nextRefreshAt = null;
  lastCheckedKeyFingerprint = '';
  syncCooldownByYear.clear();
  inflightSyncByYear.clear();
}

resetIntegrationState();

function isValidRealDateForYear(dateStr, expectedYear) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (expectedYear && y !== Number(expectedYear)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function getKnownBaselineEntry(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const year = Number(dateStr.slice(0, 4));
  const list = VERIFIED_FESTIVAL_BASELINES[year];
  if (!list) return null;
  return list.find(item => item.date === dateStr) || null;
}

function getKnownFestivalName(dateStr) {
  return getKnownBaselineEntry(dateStr)?.name || null;
}

/**
 * Determine festival crowd tier, extended-hours flag, and special capacity without
 * automatically treating every Hindu calendar observance as a major midnight event.
 */
function inferFestivalMetadata(name, dateStr) {
  const baseline = getKnownBaselineEntry(dateStr);
  if (baseline) {
    return {
      name: (name && String(name).trim()) || baseline.name,
      crowdImpact: baseline.crowdImpact,
      extendedHours: Boolean(baseline.extendedHours),
      slotCapacity: baseline.slotCapacity != null ? Number(baseline.slotCapacity) : null
    };
  }

  const label = (name && String(name).trim()) || 'Mandir Parv / Festival';
  const lower = label.toLowerCase();

  if (/(janmashtami(?!.*smarta)|radhashtami|\bholi\b|dhulandi|diwali|deepawali|govardhan|annakut|shivaratri|ram navami|sharad purnima|devutthana|prabodhini|dev deepawali)/i.test(lower)) {
    return { name: label, crowdImpact: 'major', extendedHours: true, slotCapacity: 784 };
  }
  if (/(makar sankranti|holika dahan|akshaya tritiya|guru purnima|hariyali teej|raksha bandhan|dussehra|vijayadashami|gita jayanti|mokshada ekadashi|nirjala ekadashi|nandotsav)/i.test(lower)) {
    return { name: label, crowdImpact: 'major', extendedHours: false, slotCapacity: 550 };
  }
  if (/(ekadashi|purnima|navratri|ashtami|hanuman jayanti|vasant panchami|dhanteras|bhai dooj|tulsi vivah|vivah panchami|ganga dussehra|smarta janmashtami)/i.test(lower)) {
    return { name: label, crowdImpact: 'moderate', extendedHours: false, slotCapacity: null };
  }

  return { name: label, crowdImpact: 'observance', extendedHours: false, slotCapacity: null };
}

function normalizeEntryObject(rawItem, defaultSource = 'verified_baseline') {
  const dateStr = typeof rawItem === 'string'
    ? rawItem.trim()
    : (typeof rawItem?.date === 'string' ? rawItem.date.trim() : '');
  const rawName = typeof rawItem === 'object' && rawItem?.name ? String(rawItem.name).trim() : null;
  const inferred = inferFestivalMetadata(rawName, dateStr);

  const validImpact = ['major', 'moderate', 'observance'].includes(rawItem?.crowdImpact)
    ? rawItem.crowdImpact
    : inferred.crowdImpact;
  const extendedHours = typeof rawItem === 'object' && typeof rawItem?.extendedHours === 'boolean'
    ? rawItem.extendedHours
    : inferred.extendedHours;
  const rawCap = typeof rawItem === 'object' && rawItem?.slotCapacity != null ? Number(rawItem.slotCapacity) : inferred.slotCapacity;
  const slotCapacity = Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap) : null;
  const source = typeof rawItem === 'object' && rawItem?.source ? rawItem.source : defaultSource;

  return {
    date: dateStr,
    name: inferred.name,
    crowdImpact: validImpact,
    extendedHours,
    slotCapacity,
    source
  };
}

function normalizeFestivalItems(rawItems, targetYear, defaultSource = 'api') {
  const byDate = new Map();
  if (!Array.isArray(rawItems)) return [];

  for (const item of rawItems) {
    const dateStr = typeof item === 'string' ? item.trim() : (typeof item?.date === 'string' ? item.date.trim() : '');
    if (!isValidRealDateForYear(dateStr, targetYear)) continue;

    const normalized = normalizeEntryObject(item, defaultSource);
    const existing = byDate.get(dateStr);
    if (!existing) {
      byDate.set(dateStr, normalized);
    } else if (normalized.name && (!existing.name || existing.name === 'Mandir Parv / Festival')) {
      byDate.set(dateStr, normalized);
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function mergeExternalEntriesWithAdminOverrides(apiEntries, existingDoc, targetYear) {
  const excludedSet = new Set(Array.isArray(existingDoc?.excludedDates) ? existingDoc.excludedDates : []);
  const adminMap = new Map();

  if (existingDoc && Array.isArray(existingDoc.festivals)) {
    for (const raw of existingDoc.festivals) {
      if (raw && raw.source === 'admin' && isValidRealDateForYear(raw.date, targetYear)) {
        adminMap.set(raw.date, normalizeEntryObject(raw, 'admin'));
      }
    }
  }

  const merged = new Map();
  for (const entry of apiEntries) {
    if (excludedSet.has(entry.date)) continue;
    if (!adminMap.has(entry.date)) {
      merged.set(entry.date, entry);
    }
  }

  // Admin entries always survive external syncs (even if absent from external API)
  for (const [dateStr, adminEntry] of adminMap.entries()) {
    merged.set(dateStr, adminEntry);
  }

  const festivals = Array.from(merged.values()).sort((a, b) => a.date.localeCompare(b.date));
  const dates = festivals.map(f => f.date);
  const extendedDates = festivals.filter(f => f.extendedHours).map(f => f.date);

  return {
    festivals,
    dates,
    extendedDates,
    excludedDates: Array.from(excludedSet).sort()
  };
}

function classifyHttpFailure(httpStatus, bodyText = '') {
  const lower = String(bodyText || '').toLowerCase();
  if (httpStatus === 429) {
    return {
      errorType: 'RATE_LIMITED',
      errorMessage: 'Festival API rate limit exceeded (HTTP 429).'
    };
  }
  if (httpStatus === 401 || httpStatus === 403) {
    if (lower.includes('expired') || lower.includes('renew') || lower.includes('subscription') || httpStatus === 403) {
      return {
        errorType: 'EXPIRED_KEY',
        errorMessage: `Festival API key expired or forbidden (HTTP ${httpStatus}).`
      };
    }
    return {
      errorType: 'INVALID_KEY',
      errorMessage: `Festival API rejected key (HTTP ${httpStatus}: invalid or inactive API key).`
    };
  }
  return {
    errorType: 'NETWORK_ERROR',
    errorMessage: `Festival API returned HTTP ${httpStatus}.`
  };
}

function status() {
  if (!getEffectiveFestivalKey()) {
    return 'MISSING_KEY';
  }
  return currentStatus;
}

function getLastSuccessAt() {
  return lastSuccessAt;
}

function getErrorInfo() {
  if (!getEffectiveFestivalKey()) {
    return {
      errorType: 'MISSING_KEY',
      errorMessage: 'FESTIVAL_API_KEY is not configured.'
    };
  }
  return {
    errorType: lastErrorType,
    errorMessage: lastErrorMessage
  };
}

/**
 * Seed verified baseline into `Festival` ONLY when the requested year has no stored
 * dates in MongoDB (and never overwrite existing live/manual/admin records).
 */
async function ensureYearBaselineIfEmpty(year) {
  const targetYear = Number(year);
  const existing = await Festival.findOne({ year: targetYear });
  if (existing && Array.isArray(existing.dates) && existing.dates.length > 0) {
    return existing;
  }

  // Respect explicitly excluded dates if admin cleared the year deliberately
  const excludedSet = new Set(Array.isArray(existing?.excludedDates) ? existing.excludedDates : []);

  // Legacy migration read fallback: check if `Config` has dates for this specific year
  const legacyConfig = await Config.findOne({ key: 'festivals' }).lean();
  const legacyYearDates = (legacyConfig?.value?.dates || [])
    .filter(d => isValidRealDateForYear(d, targetYear) && !excludedSet.has(d));

  if (legacyYearDates.length > 0) {
    const entries = normalizeFestivalItems(legacyYearDates, targetYear, 'verified_baseline');
    const saved = await Festival.findOneAndUpdate(
      { year: targetYear },
      {
        $set: {
          year: targetYear,
          dates: entries.map(e => e.date),
          extendedDates: entries.filter(e => e.extendedHours).map(e => e.date),
          festivals: entries,
          source: legacyConfig.source || 'Migrated Config Baseline',
          updatedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );
    notifyCacheInvalidation();
    return saved;
  }

  const verifiedBaseline = VERIFIED_FESTIVAL_BASELINES[targetYear];
  if (verifiedBaseline && verifiedBaseline.length > 0 && excludedSet.size === 0) {
    const entries = normalizeFestivalItems(verifiedBaseline, targetYear, 'verified_baseline');
    const saved = await Festival.findOneAndUpdate(
      { year: targetYear },
      {
        $setOnInsert: {
          year: targetYear,
          dates: entries.map(e => e.date),
          extendedDates: entries.filter(e => e.extendedHours).map(e => e.date),
          festivals: entries,
          source: 'Verified Mathura / Drik Panchang Baseline',
          updatedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );
    notifyCacheInvalidation();
    return saved;
  }

  return existing || null;
}

/**
 * Fetch festival dates and configuration for a given year from unified Festival store.
 */
async function fetchFestivals(year = getCurrentKolkataYear(), { seedBaseline = false } = {}) {
  const targetYear = Number(year);
  try {
    let festDoc = await Festival.findOne({ year: targetYear }).lean();

    if ((!festDoc || !Array.isArray(festDoc.dates) || festDoc.dates.length === 0) && seedBaseline) {
      const seeded = await ensureYearBaselineIfEmpty(targetYear);
      festDoc = seeded ? (typeof seeded.toObject === 'function' ? seeded.toObject() : seeded) : null;
    }

    if (festDoc && Array.isArray(festDoc.dates) && festDoc.dates.length > 0) {
      const existingMap = new Map((festDoc.festivals || []).map(f => [f.date, f]));
      const entries = festDoc.dates
        .filter(d => isValidRealDateForYear(d, targetYear))
        .sort()
        .map(d => normalizeEntryObject(existingMap.get(d) || d, festDoc.source === 'Admin Manual Update' ? 'admin' : 'verified_baseline'));

      const extendedDates = entries.filter(e => e.extendedHours).map(e => e.date);

      return {
        status: status(),
        year: targetYear,
        dates: entries.map(e => e.date),
        extendedDates,
        festivals: entries,
        count: entries.length,
        source: festDoc.source || 'mongodb'
      };
    }

    const configDoc = await Config.findOne({ key: 'festivals' }).lean();
    const excludedSet = new Set(Array.isArray(festDoc?.excludedDates) ? festDoc.excludedDates : []);
    const legacyDates = (configDoc?.value?.dates || [])
      .filter(d => isValidRealDateForYear(d, targetYear) && !excludedSet.has(d));
    const entries = normalizeFestivalItems(legacyDates, targetYear, 'verified_baseline');

    return {
      status: status(),
      year: targetYear,
      dates: entries.map(e => e.date),
      extendedDates: entries.filter(e => e.extendedHours).map(e => e.date),
      festivals: entries,
      count: entries.length,
      source: entries.length > 0 ? (configDoc?.source || 'legacy_config') : 'unavailable'
    };
  } catch (err) {
    console.error('[festivals integration] Error reading festival dates:', err.message);
    return {
      status: 'FALLBACK',
      year: targetYear,
      dates: [],
      extendedDates: [],
      festivals: [],
      count: 0,
      source: 'unavailable'
    };
  }
}

/**
 * Synchronize festival dates for a given year (or array of years) with Panchang provider or fallback.
 */
async function syncFestivals({ apiKey, year, years, mockResponse, force = false, seedBaselineOnFailure = false } = {}) {
  if (Array.isArray(years) && years.length > 0) {
    const results = [];
    for (const y of years) {
      results.push(await syncFestivals({ apiKey, year: Number(y), mockResponse, force, seedBaselineOnFailure }));
    }
    const allDates = Array.from(new Set(results.flatMap(r => r.dates || []))).sort();
    return {
      success: results.some(r => r.success),
      status: status(),
      errorType: lastErrorType,
      errorMessage: lastErrorMessage,
      years: results.map(r => r.year),
      dates: allDates,
      count: allDates.length,
      results
    };
  }

  let inferredYear = year ? Number(year) : null;
  if (!inferredYear && mockResponse && Array.isArray(mockResponse.festivals) && mockResponse.festivals.length > 0) {
    const first = mockResponse.festivals[0];
    const firstStr = typeof first === 'string' ? first : first?.date;
    if (typeof firstStr === 'string' && /^\d{4}-/.test(firstStr)) {
      inferredYear = Number(firstStr.slice(0, 4));
    }
  }
  const currentYear = inferredYear || getCurrentKolkataYear();
  const key = getEffectiveFestivalKey(apiKey);
  const now = Date.now();

  const keyFingerprint = key ? `${key.length}:${key.slice(0, 4)}:${key.slice(-4)}` : '';
  if (keyFingerprint !== lastCheckedKeyFingerprint) {
    syncCooldownByYear.clear();
    lastCheckedKeyFingerprint = keyFingerprint;
  }

  // Handle controlled mock test mode (preserves Admin overrides & excludedDates cleanly)
  if (mockResponse !== undefined) {
    const rawList = (typeof mockResponse === 'object' && mockResponse !== null && Array.isArray(mockResponse.festivals))
      ? mockResponse.festivals
      : [];
    const entries = normalizeFestivalItems(rawList, currentYear, 'api');

    if (entries.length === 0) {
      const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
      currentStatus = key ? 'FALLBACK' : 'MISSING_KEY';
      lastErrorType = 'INVALID_RESPONSE';
      lastErrorMessage = 'Provider returned zero valid festival dates.';
      return {
        success: false,
        status: currentStatus,
        errorType: lastErrorType,
        error: lastErrorMessage,
        year: currentYear,
        dates: existing.dates,
        extendedDates: existing.extendedDates,
        count: existing.dates.length,
        preservedPrevious: true
      };
    }

    const existingDoc = await Festival.findOne({ year: currentYear }).lean();
    const merged = mergeExternalEntriesWithAdminOverrides(entries, existingDoc, currentYear);
    const syncedNow = new Date();

    await Festival.findOneAndUpdate(
      { year: currentYear },
      {
        $set: {
          year: currentYear,
          dates: merged.dates,
          extendedDates: merged.extendedDates,
          festivals: merged.festivals,
          excludedDates: merged.excludedDates,
          source: 'Controlled Mock / Test',
          lastSyncedAt: syncedNow,
          updatedAt: syncedNow
        }
      },
      { upsert: true, new: true }
    );

    currentStatus = 'LIVE';
    lastSuccessAt = syncedNow;
    lastAttemptAt = syncedNow;
    lastErrorType = 'NONE';
    lastErrorMessage = null;
    nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
    notifyCacheInvalidation();

    return {
      success: true,
      status: currentStatus,
      errorType: 'NONE',
      year: currentYear,
      dates: merged.dates,
      extendedDates: merged.extendedDates,
      festivals: merged.festivals,
      count: merged.dates.length,
      preservedPrevious: false,
      lastSuccessAt
    };
  }

  if (inflightSyncByYear.has(currentYear)) {
    return inflightSyncByYear.get(currentYear);
  }

  const runPromise = (async () => {
    const cooldownEntry = syncCooldownByYear.get(currentYear);
    if (!force && cooldownEntry && now < cooldownEntry.cooldownUntil) {
      const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
      return {
        success: currentStatus === 'LIVE',
        status: status(),
        errorType: lastErrorType,
        error: lastErrorMessage,
        year: currentYear,
        dates: existing.dates,
        extendedDates: existing.extendedDates,
        count: existing.dates.length,
        preservedPrevious: existing.dates.length > 0,
        cachedSkip: true
      };
    }

    lastAttemptAt = new Date(now);

    if (!key) {
      currentStatus = 'MISSING_KEY';
      lastErrorType = 'MISSING_KEY';
      lastErrorMessage = 'FESTIVAL_API_KEY is not configured.';
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
      syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

      const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
      return {
        success: false,
        status: 'MISSING_KEY',
        errorType: 'MISSING_KEY',
        error: lastErrorMessage,
        year: currentYear,
        dates: existing.dates,
        extendedDates: existing.extendedDates,
        count: existing.dates.length,
        preservedPrevious: existing.dates.length > 0
      };
    }

    try {
      const url = `https://shubh.live/api/v1/panchang/festivals?lat=${LAT}&lon=${LON}&year=${currentYear}`;
      const res = await fetch(url, {
        headers: { 'X-API-Key': key },
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const classified = classifyHttpFailure(res.status, errBody);
        currentStatus = 'FALLBACK';
        lastErrorType = classified.errorType;
        lastErrorMessage = classified.errorMessage;

        let cooldownMs = ADMIN_COOLDOWN_MS;
        if (classified.errorType === 'INVALID_KEY' || classified.errorType === 'EXPIRED_KEY') {
          cooldownMs = AUTH_ERROR_COOLDOWN_MS;
        } else if (res.status === 429) {
          const retryAfter = parseInt(res.headers?.get?.('retry-after') || '', 10);
          cooldownMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : ADMIN_COOLDOWN_MS;
        }

        nextRefreshAt = new Date(now + cooldownMs);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + cooldownMs });
        console.warn(`[festivals integration] ${classified.errorMessage} Preserving stored dates for ${currentYear}.`);

        const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
        return {
          success: false,
          status: 'FALLBACK',
          errorType: classified.errorType,
          error: classified.errorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      let data;
      try {
        data = await res.json();
      } catch {
        currentStatus = 'FALLBACK';
        lastErrorType = 'INVALID_RESPONSE';
        lastErrorMessage = 'Festival API returned invalid JSON.';
        nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

        const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
        return {
          success: false,
          status: 'FALLBACK',
          errorType: 'INVALID_RESPONSE',
          error: lastErrorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      if (!data || !Array.isArray(data.festivals)) {
        currentStatus = 'FALLBACK';
        lastErrorType = 'INVALID_RESPONSE';
        lastErrorMessage = 'Festival API response missing festivals array.';
        nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

        const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
        return {
          success: false,
          status: 'FALLBACK',
          errorType: 'INVALID_RESPONSE',
          error: lastErrorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      const apiEntries = normalizeFestivalItems(data.festivals, currentYear, 'api');
      if (apiEntries.length === 0) {
        currentStatus = 'FALLBACK';
        lastErrorType = 'INVALID_RESPONSE';
        lastErrorMessage = `Festival API returned zero valid dates for year ${currentYear}.`;
        nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

        const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
        return {
          success: false,
          status: 'FALLBACK',
          errorType: 'INVALID_RESPONSE',
          error: lastErrorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      // Merge incoming API records while preserving Admin-added/edited/deleted entries
      const existingDoc = await Festival.findOne({ year: currentYear }).lean();
      const merged = mergeExternalEntriesWithAdminOverrides(apiEntries, existingDoc, currentYear);
      const syncedNow = new Date();

      await Festival.findOneAndUpdate(
        { year: currentYear },
        {
          $set: {
            year: currentYear,
            dates: merged.dates,
            extendedDates: merged.extendedDates,
            festivals: merged.festivals,
            excludedDates: merged.excludedDates,
            source: 'ShubhAI Panchang API',
            lastSyncedAt: syncedNow,
            updatedAt: syncedNow
          }
        },
        { upsert: true, new: true }
      );

      currentStatus = 'LIVE';
      lastSuccessAt = syncedNow;
      lastErrorType = 'NONE';
      lastErrorMessage = null;
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
      syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });
      notifyCacheInvalidation();

      return {
        success: true,
        status: 'LIVE',
        errorType: 'NONE',
        year: currentYear,
        dates: merged.dates,
        extendedDates: merged.extendedDates,
        festivals: merged.festivals,
        count: merged.dates.length,
        preservedPrevious: false,
        lastSuccessAt
      };
    } catch (err) {
      currentStatus = 'FALLBACK';
      lastErrorType = 'NETWORK_ERROR';
      lastErrorMessage = err.message || 'Network failure contacting Festival API.';
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
      syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });
      console.warn('[festivals integration] Live sync failed:', err.message);

      const existing = await fetchFestivals(currentYear, { seedBaseline: seedBaselineOnFailure });
      return {
        success: false,
        status: 'FALLBACK',
        errorType: 'NETWORK_ERROR',
        error: lastErrorMessage,
        year: currentYear,
        dates: existing.dates,
        extendedDates: existing.extendedDates,
        count: existing.dates.length,
        preservedPrevious: existing.dates.length > 0
      };
    }
  })();

  inflightSyncByYear.set(currentYear, runPromise);
  try {
    return await runPromise;
  } finally {
    inflightSyncByYear.delete(currentYear);
  }
}

async function syncCurrentAndUpcomingYears({ force = false } = {}) {
  const currentYear = getCurrentKolkataYear();
  return syncFestivals({
    years: [currentYear, currentYear + 1],
    force,
    seedBaselineOnFailure: true
  });
}

async function ensureFestivalsForYears(years = []) {
  const uniqueYears = Array.from(new Set(years.map(Number).filter(y => Number.isInteger(y) && y >= 2020 && y <= 2100)));
  for (const y of uniqueYears) {
    const existing = await Festival.findOne({ year: y }).lean();
    const hasDates = existing && Array.isArray(existing.dates) && existing.dates.length > 0;
    const adminCleared = existing && (!existing.dates || existing.dates.length === 0) && Array.isArray(existing.excludedDates) && existing.excludedDates.length > 0;
    if (!hasDates && !adminCleared) {
      await syncFestivals({ year: y, seedBaselineOnFailure: true });
    }
  }
}

/**
 * Admin manual addition / update of festival date.
 * Marks entry `source: 'admin'` so future external API syncs preserve it.
 * Note: Never touches confirmed bookings or Slot documents.
 */
async function addFestivalDate(dateStr, year = null, name = null, options = {}) {
  if (!isValidRealDateForYear(dateStr)) {
    throw new Error('Invalid date format. Expected valid YYYY-MM-DD.');
  }

  const parsedYear = Number(dateStr.slice(0, 4));
  const currentYear = year ? Number(year) : parsedYear;
  if (parsedYear !== currentYear) {
    throw new Error(`Date ${dateStr} does not match target year ${currentYear}.`);
  }

  const existing = await Festival.findOne({ year: currentYear }).lean();
  const existingEntries = existing
    ? normalizeFestivalItems(existing.festivals?.length ? existing.festivals : existing.dates, currentYear, 'verified_baseline')
    : [];

  const prevForDate = existingEntries.find(f => f.date === dateStr);
  const inferred = inferFestivalMetadata(name || prevForDate?.name, dateStr);
  const crowdImpact = ['major', 'moderate', 'observance'].includes(options?.crowdImpact)
    ? options.crowdImpact
    : (prevForDate?.crowdImpact || (/ekadashi|vrat|chauth|saptami|panchami|purnima/i.test(String(name || '')) ? inferred.crowdImpact : 'major'));
  const extendedHours = options?.extendedHours !== undefined
    ? Boolean(options.extendedHours)
    : (prevForDate ? Boolean(prevForDate.extendedHours) : false);
  const slotCapacityRaw = options?.slotCapacity !== undefined
    ? (options.slotCapacity === '' || options.slotCapacity === null ? null : Number(options.slotCapacity))
    : (prevForDate?.slotCapacity ?? null);
  const slotCapacity = Number.isFinite(slotCapacityRaw) && slotCapacityRaw > 0 ? Math.round(slotCapacityRaw) : null;

  const entry = {
    date: dateStr,
    name: (name && String(name).trim()) || prevForDate?.name || inferred.name || 'Mandir Parv / Festival',
    crowdImpact,
    extendedHours,
    slotCapacity,
    source: 'admin'
  };

  const filtered = existingEntries.filter(f => f.date !== dateStr);
  filtered.push(entry);
  filtered.sort((a, b) => a.date.localeCompare(b.date));

  const dates = filtered.map(f => f.date);
  const extendedDates = filtered.filter(f => f.extendedHours).map(f => f.date);
  const excludedDates = (existing?.excludedDates || []).filter(d => d !== dateStr);

  await Festival.findOneAndUpdate(
    { year: currentYear },
    {
      $set: {
        year: currentYear,
        dates,
        extendedDates,
        festivals: filtered,
        excludedDates,
        source: 'Admin Manual Update',
        updatedAt: new Date()
      }
    },
    { upsert: true, new: true }
  );

  notifyCacheInvalidation();
  return fetchFestivals(currentYear);
}

/**
 * Admin manual update of an existing festival date or configuration.
 */
async function updateFestivalDate({ oldDate, date, name, year, crowdImpact, extendedHours, slotCapacity } = {}) {
  const newDate = (date || oldDate || '').trim();
  if (!isValidRealDateForYear(newDate)) {
    throw new Error('Invalid new date format. Expected valid YYYY-MM-DD.');
  }

  const targetYear = Number(year || newDate.slice(0, 4));
  if (Number(newDate.slice(0, 4)) !== targetYear) {
    throw new Error(`Date ${newDate} does not belong to year ${targetYear}.`);
  }

  if (oldDate && oldDate !== newDate) {
    const oldYear = Number(String(oldDate).slice(0, 4));
    await removeFestivalDate(oldDate, oldYear);
  }

  return addFestivalDate(newDate, targetYear, name, { crowdImpact, extendedHours, slotCapacity });
}

/**
 * Admin manual removal of festival date.
 * Records removed date in `excludedDates` so future external API syncs do not re-add it.
 * Note: Never alters or invalidates existing Slot or Family bookings for that date.
 */
async function removeFestivalDate(dateStr, year = null) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error('Invalid date format. Expected YYYY-MM-DD.');
  }
  const currentYear = Number(year || dateStr.slice(0, 4));
  await Festival.findOneAndUpdate(
    { year: currentYear },
    {
      $pull: { dates: dateStr, extendedDates: dateStr, festivals: { date: dateStr } },
      $addToSet: { excludedDates: dateStr },
      $set: { source: 'Admin Manual Update', updatedAt: new Date() }
    },
    { upsert: true }
  );

  notifyCacheInvalidation();
  return fetchFestivals(currentYear);
}

/**
 * Comprehensive health summary for Admin Dashboard.
 */
async function getHealthStatus() {
  const docs = await Festival.find({}).sort({ year: 1 }).lean();
  const yearsSummary = docs.map(d => ({
    year: d.year,
    count: Array.isArray(d.dates) ? d.dates.length : 0,
    extendedCount: Array.isArray(d.extendedDates) ? d.extendedDates.length : 0,
    adminOverrideCount: Array.isArray(d.festivals) ? d.festivals.filter(f => f.source === 'admin').length : 0,
    source: d.source || 'mongodb',
    updatedAt: d.updatedAt || null,
    lastSyncedAt: d.lastSyncedAt || null
  }));
  const availableYears = yearsSummary.filter(y => y.count > 0).map(y => y.year);
  const totalFestivalDates = yearsSummary.reduce((sum, y) => sum + y.count, 0);
  const errInfo = getErrorInfo();

  return {
    status: status(),
    errorType: errInfo.errorType,
    errorMessage: errInfo.errorMessage,
    lastSuccessAt,
    lastAttemptAt,
    nextScheduledRefresh: nextRefreshAt || new Date(Date.now() + ADMIN_COOLDOWN_MS),
    availableYears,
    totalFestivalDates,
    yearsSummary
  };
}

module.exports = {
  fetch: fetchFestivals,
  fetchFestivals,
  status,
  getLastSuccessAt,
  getErrorInfo,
  getHealthStatus,
  syncFestivals,
  syncCurrentAndUpcomingYears,
  ensureFestivalsForYears,
  ensureYearBaselineIfEmpty,
  addFestivalDate,
  updateFestivalDate,
  removeFestivalDate,
  inferFestivalMetadata,
  getKnownFestivalName,
  isValidRealDateForYear,
  resetIntegrationState,
  registerCacheInvalidator,
  VERIFIED_FESTIVAL_BASELINES,
  BASELINE_FESTIVALS
};
