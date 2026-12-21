/**
 * festivals.js — Zero-Mandatory-Cost Mathura / Braj Festival Calendar Manager.
 *
 * Precedence Order (highest to lowest):
 *  1. Admin-approved overrides, edits, approvals & exclusions (`source: 'admin'`, `excludedDates`)
 *  2. Independently verified regional baselines (`2026`, `2027` `verified_baseline`;
 *     independently cross-checked `2028` dates `verified_regional`)
 *  3. Validated offline astronomical calculations (`mathuraPanchangEngine`:
 *     @ishubhamx/panchangam-js MIT + astronomy-engine MIT for Mathura 27.4924°N, 77.6737°E IST)
 *  4. Optional external ShubhAI Panchang API synchronization (strictly opt-in via valid key)
 *  5. Explicit missing-data / UNAVAILABLE state for unsupported horizons (never fabricated)
 *
 * Truthful Status Vocabulary:
 *   OFFLINE VERIFIED | CALCULATED | LIVE API | PARTIAL COVERAGE | REVIEW REQUIRED | UNAVAILABLE
 */

const { env } = require('../config/env');
const Festival = require('../models/Festival');
const Config = require('../models/Config');
const mathuraPanchangEngine = require('../services/mathuraPanchangEngine');

const LAT = mathuraPanchangEngine.MATHURA_LAT;
const LON = mathuraPanchangEngine.MATHURA_LON;
const ADMIN_COOLDOWN_MS = 60 * 60 * 1000;
const AUTH_ERROR_COOLDOWN_MS = 6 * 60 * 60 * 1000;

// Preserved Verified 2026 Dates (ShubhAI Panchang + Mathura Drik Panchang IST)
const VERIFIED_2026_FESTIVALS = [
  { date: '2026-01-14', name: 'Makar Sankranti / Shattila Ekadashi', festivalNames: ['Makar Sankranti', 'Shattila Ekadashi'], crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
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
  { date: '2026-04-02', name: 'Hanuman Jayanti / Chaitra Purnima', festivalNames: ['Hanuman Jayanti', 'Chaitra Purnima'], crowdImpact: 'moderate', extendedHours: false, slotCapacity: null },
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
  { date: '2026-12-20', name: 'Mokshada Ekadashi & Gita Jayanti', festivalNames: ['Mokshada Ekadashi', 'Gita Jayanti'], crowdImpact: 'major', extendedHours: false, slotCapacity: 550 },
  { date: '2026-12-23', name: 'Margashirsha Purnima', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null }
];

// Preserved Verified 2027 Dates (Drik Panchang Vaishnava / Braj calculations for Mathura IST)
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

// Independently cross-checked 2028 major regional Mathura / Drik Panchang dates (23 core observances)
// Remaining 2028 dates are dynamically computed by mathuraPanchangEngine; uncertain boundaries remain flagged.
const VERIFIED_2028_REGIONAL = [
  { date: '2028-01-15', name: 'Makar Sankranti', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-01-31', name: 'Vasant Panchami', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-02-23', name: 'Maha Shivaratri', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-03-10', name: 'Holika Dahan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-03-11', name: 'Holi / Dhulandi (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-03-27', name: 'Chaitra Navratri Ghatasthapana', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-04-03', name: 'Chaitra Durga Ashtami / Ram Navami', festivalNames: ['Chaitra Durga Ashtami', 'Ram Navami'], crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-04-27', name: 'Akshaya Tritiya', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-07-06', name: 'Guru Purnima', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-07-24', name: 'Hariyali Teej (Braj)', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-08-05', name: 'Raksha Bandhan', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-08-13', name: 'Shri Krishna Janmashtami (Mathura / Vaishnava)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-08-23', name: 'Ganesh Chaturthi', crowdImpact: 'observance', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-08-27', name: 'Radhashtami (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-09-19', name: 'Sharad Navratri Ghatasthapana', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-09-27', name: 'Dussehra / Vijayadashami', crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' },
  { date: '2028-10-15', name: 'Dhanteras', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-10-17', name: 'Diwali / Deepawali', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-10-18', name: 'Govardhan Puja / Annakut (Braj)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-10-19', name: 'Bhai Dooj / Yam Dwitiya (Mathura)', crowdImpact: 'moderate', extendedHours: false, slotCapacity: null, source: 'verified_regional' },
  { date: '2028-10-28', name: 'Devutthana / Prabodhini Ekadashi (Mathura)', crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-11-02', name: 'Dev Deepawali / Kartik Purnima', festivalNames: ['Dev Deepawali', 'Kartik Purnima'], crowdImpact: 'major', extendedHours: true, slotCapacity: 784, source: 'verified_regional' },
  { date: '2028-11-27', name: 'Mokshada Ekadashi & Gita Jayanti', festivalNames: ['Mokshada Ekadashi', 'Gita Jayanti'], crowdImpact: 'major', extendedHours: false, slotCapacity: 550, source: 'verified_regional' }
];

const VERIFIED_FESTIVAL_BASELINES = {
  2026: VERIFIED_2026_FESTIVALS,
  2027: VERIFIED_2027_FESTIVALS
};

const VERIFIED_REGIONAL_MAP = {
  2028: VERIFIED_2028_REGIONAL
};

const BASELINE_FESTIVALS = VERIFIED_2026_FESTIVALS.map(f => f.date);

// Runtime health telemetry
let externalApiStatus = 'DISABLED';
let lastSuccessAt = null;
let lastAttemptAt = null;
let lastErrorType = 'NONE';
let lastErrorMessage = null;
let nextRefreshAt = null;
let lastCheckedKeyFingerprint = '';
const syncCooldownByYear = new Map();
const inflightSyncByYear = new Map();
const inflightPrepareByYear = new Map();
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

function isExternalSyncEnabled(overrideOptIn) {
  const optedIn = overrideOptIn !== undefined
    ? Boolean(overrideOptIn)
    : (String(process.env.FESTIVAL_EXTERNAL_SYNC || '').trim().toLowerCase() === 'true');
  if (!optedIn) {
    return false;
  }
  return Boolean(getEffectiveFestivalKey());
}

function resetIntegrationState() {
  const extEnabled = isExternalSyncEnabled();
  externalApiStatus = extEnabled ? 'CONFIGURED' : 'DISABLED';
  lastSuccessAt = null;
  lastAttemptAt = null;
  lastErrorType = 'NONE';
  lastErrorMessage = extEnabled ? null : 'External ShubhAI sync disabled (offline Panchang engine active).';
  nextRefreshAt = null;
  lastCheckedKeyFingerprint = '';
  syncCooldownByYear.clear();
  inflightSyncByYear.clear();
  inflightPrepareByYear.clear();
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
  const list = VERIFIED_FESTIVAL_BASELINES[year] || VERIFIED_REGIONAL_MAP[year];
  if (!list) return null;
  return list.find(item => item.date === dateStr) || null;
}

function getKnownFestivalName(dateStr) {
  return getKnownBaselineEntry(dateStr)?.name || null;
}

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
  const source = typeof rawItem === 'object' && rawItem?.source ? rawItem.source : defaultSource;
  const isApprovedScheduleSource = ['admin', 'verified_baseline', 'verified_regional'].includes(source);
  const needsReview = Boolean(rawItem?.needsReview && source !== 'admin');

  const rawSuggestedExt = typeof rawItem === 'object' && typeof rawItem?.suggestedExtendedHours === 'boolean'
    ? rawItem.suggestedExtendedHours
    : (typeof rawItem === 'object' && typeof rawItem?.extendedHours === 'boolean' ? rawItem.extendedHours : Boolean(inferred.extendedHours));
  const rawSuggestedCapNum = typeof rawItem === 'object' && rawItem?.suggestedSlotCapacity != null
    ? Number(rawItem.suggestedSlotCapacity)
    : (typeof rawItem === 'object' && rawItem?.slotCapacity != null ? Number(rawItem.slotCapacity) : inferred.slotCapacity);
  const suggestedSlotCapacity = Number.isFinite(rawSuggestedCapNum) && rawSuggestedCapNum > 0 ? Math.round(rawSuggestedCapNum) : null;

  // Unverified / review-pending dates CANNOT silently change operational hours or booking capacities
  let extendedHours = false;
  let slotCapacity = null;
  if (isApprovedScheduleSource && !needsReview) {
    extendedHours = typeof rawItem === 'object' && typeof rawItem?.extendedHours === 'boolean'
      ? rawItem.extendedHours
      : Boolean(inferred.extendedHours);
    const rawCap = typeof rawItem === 'object' && rawItem?.slotCapacity != null ? Number(rawItem.slotCapacity) : inferred.slotCapacity;
    slotCapacity = Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap) : null;
  }

  const rawNames = typeof rawItem === 'object' && Array.isArray(rawItem?.festivalNames) && rawItem.festivalNames.length > 0
    ? Array.from(new Set(rawItem.festivalNames.map(s => String(s).trim()).filter(Boolean)))
    : [inferred.name];

  return {
    date: dateStr,
    name: inferred.name,
    festivalNames: rawNames,
    crowdImpact: validImpact,
    extendedHours,
    slotCapacity,
    suggestedExtendedHours: rawSuggestedExt,
    suggestedSlotCapacity,
    source,
    needsReview,
    reviewReason: source !== 'admin' ? (rawItem?.reviewReason || null) : null,
    approvedBy: rawItem?.approvedBy || null,
    approvedAt: rawItem?.approvedAt || null,
    calculationNote: rawItem?.calculationNote || null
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
    byDate.set(dateStr, mathuraPanchangEngine.mergeSameDateItems(existing, normalized));
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 5-Tier Precedence Resolver:
 *   1. Admin overrides (`source: 'admin'`) + `excludedDates`
 *   2. Independently verified regional baselines (2026, 2027 `verified_baseline`; 2028 `verified_regional`)
 *   3. Validated offline astronomical calculation (`mathuraPanchangEngine`)
 *   4. Optional external API (`apiEntries` or preserved `existingDoc` non-admin API records)
 *   5. Explicit empty/unavailable for out-of-range unsupported years
 */
async function resolveYearWithPrecedenceAsync({ targetYear, existingDoc = null, apiEntries = [] } = {}) {
  const excludedSet = new Set(Array.isArray(existingDoc?.excludedDates) ? existingDoc.excludedDates : []);
  const hasFullBaselineYear = Boolean(VERIFIED_FESTIVAL_BASELINES[targetYear]);
  const calc = hasFullBaselineYear
    ? { supported: true, festivals: [] }
    : await mathuraPanchangEngine.calculateFestivalsForYearAsync(targetYear);
  return buildPrecedenceResolution({ targetYear, existingDoc, apiEntries, excludedSet, calc, hasFullBaselineYear });
}

function resolveYearWithPrecedence({ targetYear, existingDoc = null, apiEntries = [] } = {}) {
  const excludedSet = new Set(Array.isArray(existingDoc?.excludedDates) ? existingDoc.excludedDates : []);
  const hasFullBaselineYear = Boolean(VERIFIED_FESTIVAL_BASELINES[targetYear]);
  const calc = hasFullBaselineYear
    ? { supported: true, festivals: [] }
    : mathuraPanchangEngine.calculateFestivalsForYear(targetYear);
  return buildPrecedenceResolution({ targetYear, existingDoc, apiEntries, excludedSet, calc, hasFullBaselineYear });
}

function buildPrecedenceResolution({ targetYear, existingDoc, apiEntries, excludedSet, calc, hasFullBaselineYear }) {
  const byDate = new Map();

  // Tier 4 (lowest): optional external API entries or preserved existing API entries
  const existingApiList = (existingDoc?.festivals || []).filter(f => f && f.source === 'api');
  for (const item of [...existingApiList, ...apiEntries]) {
    const norm = normalizeEntryObject(item, 'api');
    if (!isValidRealDateForYear(norm.date, targetYear) || excludedSet.has(norm.date)) continue;
    byDate.set(norm.date, mathuraPanchangEngine.mergeSameDateItems(byDate.get(norm.date), norm));
  }

  // Tier 3: validated offline astronomical calculation (Mathura IST)
  if (calc.supported && Array.isArray(calc.festivals)) {
    for (const calcItem of calc.festivals) {
      if (excludedSet.has(calcItem.date)) continue;
      byDate.set(calcItem.date, normalizeEntryObject(calcItem, 'calculated'));
    }
  }

  // Tier 2: independently verified regional records
  const verifiedList = VERIFIED_FESTIVAL_BASELINES[targetYear] || VERIFIED_REGIONAL_MAP[targetYear] || [];
  const tier2Source = VERIFIED_FESTIVAL_BASELINES[targetYear] ? 'verified_baseline' : 'verified_regional';
  for (const vItem of verifiedList) {
    if (excludedSet.has(vItem.date)) continue;
    byDate.set(vItem.date, normalizeEntryObject({ ...vItem, needsReview: false, reviewReason: null }, tier2Source));
  }

  // Tier 1 (highest): Admin-approved overrides/edits & explicit approvals
  if (existingDoc && Array.isArray(existingDoc.festivals)) {
    for (const raw of existingDoc.festivals) {
      if (raw && raw.source === 'admin' && isValidRealDateForYear(raw.date, targetYear)) {
        byDate.set(raw.date, normalizeEntryObject({ ...raw, needsReview: false, reviewReason: null }, 'admin'));
      }
    }
  }

  const festivals = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const dates = festivals.map(f => f.date);
  const extendedDates = festivals.filter(f => f.extendedHours).map(f => f.date);

  return {
    festivals,
    dates,
    extendedDates,
    excludedDates: Array.from(excludedSet).sort(),
    offlineSupported: hasFullBaselineYear || calc.supported
  };
}

function classifyHttpFailure(httpStatus, bodyText = '') {
  const lower = String(bodyText || '').toLowerCase();
  if (httpStatus === 429) {
    return {
      errorType: 'RATE_LIMITED',
      errorMessage: 'Optional Festival API rate limit exceeded (HTTP 429); offline Mathura Panchang active.'
    };
  }
  if (httpStatus === 401 || httpStatus === 403) {
    if (lower.includes('expired') || lower.includes('renew') || lower.includes('subscription') || httpStatus === 403) {
      return {
        errorType: 'EXPIRED_KEY',
        errorMessage: `Optional Festival API key expired or forbidden (HTTP ${httpStatus}); offline Mathura Panchang active.`
      };
    }
    return {
      errorType: 'INVALID_KEY',
      errorMessage: `Optional Festival API rejected key (HTTP ${httpStatus}); offline Mathura Panchang active.`
    };
  }
  return {
    errorType: 'NETWORK_ERROR',
    errorMessage: `Optional Festival API returned HTTP ${httpStatus}; offline Mathura Panchang active.`
  };
}

function computeStatusFromEntries(entries = [], { liveApiSynced = false } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return 'UNAVAILABLE';
  }
  const reviewCount = entries.filter(e => e.needsReview && e.source !== 'admin').length;
  if (reviewCount > 0) {
    return 'REVIEW REQUIRED';
  }
  if (liveApiSynced) {
    return 'LIVE API';
  }
  const verifiedCount = entries.filter(e => ['admin', 'verified_baseline', 'verified_regional'].includes(e.source)).length;
  const calcCount = entries.filter(e => e.source === 'calculated').length;
  if (verifiedCount === entries.length) {
    return 'OFFLINE VERIFIED';
  }
  if (verifiedCount > 0 && calcCount > 0) {
    return 'PARTIAL COVERAGE';
  }
  if (calcCount > 0) {
    return 'CALCULATED';
  }
  return 'OFFLINE VERIFIED';
}

function summarizeYearDocSource(entries = [], hasApiSync = false) {
  if (!entries.length) return 'unavailable';
  const hasCalc = entries.some(e => e.source === 'calculated');
  const hasVerified = entries.some(e => ['verified_baseline', 'verified_regional'].includes(e.source));
  const hasAdmin = entries.some(e => e.source === 'admin');
  if (hasApiSync && externalApiStatus === 'LIVE') return 'ShubhAI Panchang + Offline Mathura Engine';
  if (hasVerified && hasCalc) return 'Verified Regional Records + Offline Mathura Panchang';
  if (hasVerified) return 'Verified Mathura / Drik Panchang Baseline';
  if (hasCalc) return 'Offline Mathura Astronomical Panchang (@ishubhamx/panchangam-js)';
  if (hasAdmin) return 'Admin Manual Calendar';
  return 'mongodb';
}

function status() {
  if (externalApiStatus === 'LIVE') return 'LIVE API';
  return 'OFFLINE VERIFIED';
}

function getLastSuccessAt() {
  return lastSuccessAt;
}

function getErrorInfo() {
  const explicitEnable = String(process.env.FESTIVAL_EXTERNAL_SYNC || '').trim().toLowerCase() === 'true';
  if (!isExternalSyncEnabled() && !(explicitEnable && lastErrorType === 'MISSING_KEY')) {
    return {
      errorType: 'NONE',
      errorMessage: null
    };
  }
  return {
    errorType: lastErrorType,
    errorMessage: lastErrorMessage
  };
}

/**
 * Populate a year's Festival document deterministically offline using Tier 1-3 precedence
 * when the year has not yet been prepared in MongoDB (never overwrites existing records).
 */
async function ensureYearPreparedIfEmpty(year) {
  const targetYear = Number(year);
  if (inflightPrepareByYear.has(targetYear)) {
    return inflightPrepareByYear.get(targetYear);
  }

  const runPrepare = (async () => {
    const existing = await Festival.findOne({ year: targetYear });
    if (existing && Array.isArray(existing.dates) && existing.dates.length > 0) {
      return existing;
    }

    const excludedSet = new Set(Array.isArray(existing?.excludedDates) ? existing.excludedDates : []);

    // Legacy single-doc Config migration read fallback if any exists
    const legacyConfig = await Config.findOne({ key: 'festivals' }).lean();
    const legacyYearDates = (legacyConfig?.value?.dates || [])
      .filter(d => isValidRealDateForYear(d, targetYear) && !excludedSet.has(d));

    const resolved = await resolveYearWithPrecedenceAsync({
      targetYear,
      existingDoc: existing ? existing.toObject() : null,
      apiEntries: legacyYearDates.map(d => normalizeEntryObject(d, 'verified_baseline'))
    });

    if (resolved.festivals.length === 0) {
      return existing || null;
    }

    const preparedAt = new Date();
    const docSource = summarizeYearDocSource(resolved.festivals, false);
    const saved = await Festival.findOneAndUpdate(
      { year: targetYear },
      {
        $set: {
          year: targetYear,
          dates: resolved.dates,
          extendedDates: resolved.extendedDates,
          festivals: resolved.festivals,
          excludedDates: resolved.excludedDates,
          source: docSource,
          lastSyncedAt: preparedAt,
          updatedAt: preparedAt
        }
      },
      { upsert: true, new: true }
    );

    if (!lastSuccessAt) lastSuccessAt = preparedAt;
    notifyCacheInvalidation();
    return saved;
  })();

  inflightPrepareByYear.set(targetYear, runPrepare);
  try {
    return await runPrepare;
  } finally {
    inflightPrepareByYear.delete(targetYear);
  }
}

/**
 * Fetch festival dates and truthful status for a specific year.
 */
async function fetchFestivals(year = getCurrentKolkataYear(), { seedBaseline = false } = {}) {
  const targetYear = Number(year);
  try {
    let festDoc = await Festival.findOne({ year: targetYear }).lean();

    if ((!festDoc || !Array.isArray(festDoc.dates) || festDoc.dates.length === 0) && seedBaseline) {
      const prepared = await ensureYearPreparedIfEmpty(targetYear);
      festDoc = prepared ? (typeof prepared.toObject === 'function' ? prepared.toObject() : prepared) : null;
    }

    if (festDoc && Array.isArray(festDoc.dates) && festDoc.dates.length > 0) {
      const existingMap = new Map((festDoc.festivals || []).map(f => [f.date, f]));
      const entries = festDoc.dates
        .filter(d => isValidRealDateForYear(d, targetYear))
        .sort()
        .map(d => normalizeEntryObject(existingMap.get(d) || d, festDoc.source === 'Admin Manual Update' ? 'admin' : 'verified_baseline'));

      const extendedDates = entries.filter(e => e.extendedHours).map(e => e.date);
      const yearStatus = computeStatusFromEntries(entries, {
        liveApiSynced: isExternalSyncEnabled() && externalApiStatus === 'LIVE' && String(festDoc.source || '').includes('ShubhAI')
      });
      const reviewCount = entries.filter(e => e.needsReview && e.source !== 'admin').length;

      return {
        status: yearStatus,
        year: targetYear,
        dates: entries.map(e => e.date),
        extendedDates,
        festivals: entries,
        count: entries.length,
        reviewRequiredCount: reviewCount,
        source: festDoc.source || 'mongodb'
      };
    }

    const configDoc = await Config.findOne({ key: 'festivals' }).lean();
    const excludedSet = new Set(Array.isArray(festDoc?.excludedDates) ? festDoc.excludedDates : []);
    const legacyDates = (configDoc?.value?.dates || [])
      .filter(d => isValidRealDateForYear(d, targetYear) && !excludedSet.has(d));
    const entries = normalizeFestivalItems(legacyDates, targetYear, 'verified_baseline');

    return {
      status: entries.length > 0 ? computeStatusFromEntries(entries) : 'UNAVAILABLE',
      year: targetYear,
      dates: entries.map(e => e.date),
      extendedDates: entries.filter(e => e.extendedHours).map(e => e.date),
      festivals: entries,
      count: entries.length,
      reviewRequiredCount: 0,
      source: entries.length > 0 ? (configDoc?.source || 'legacy_config') : 'unavailable'
    };
  } catch (err) {
    console.error('[festivals integration] Error reading festival dates:', err.message);
    return {
      status: 'UNAVAILABLE',
      year: targetYear,
      dates: [],
      extendedDates: [],
      festivals: [],
      count: 0,
      reviewRequiredCount: 0,
      source: 'unavailable'
    };
  }
}

/**
 * Synchronize / prepare festival dates for a year or range of years.
 * - Offline Panchang preparation ALWAYS runs first (zero mandatory external dependency).
 * - External ShubhAI HTTP requests are skipped completely when disabled or unconfigured.
 * - Invalid external API keys surface honest error diagnostics without disrupting offline data.
 */
async function syncFestivals({ apiKey, year, years, mockResponse, force = false, seedBaselineOnFailure = true, enableExternalSync } = {}) {
  if (Array.isArray(years) && years.length > 0) {
    const results = [];
    for (const y of years) {
      results.push(await syncFestivals({ apiKey, year: Number(y), mockResponse, force, seedBaselineOnFailure, enableExternalSync }));
    }
    const health = await getHealthStatus();
    const allDates = Array.from(new Set(results.flatMap(r => r.dates || []))).sort();
    return {
      success: results.some(r => r.success),
      status: health.status,
      externalApiStatus: health.externalApiStatus,
      errorType: health.errorType,
      errorMessage: health.errorMessage,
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
  // External sync MUST be explicitly opted into via FESTIVAL_EXTERNAL_SYNC=true (or enableExternalSync: true);
  // obsolete leftover FESTIVAL_API_KEY values cannot trigger outbound API calls when opted out.
  const optedIn = enableExternalSync !== undefined
    ? Boolean(enableExternalSync)
    : (String(process.env.FESTIVAL_EXTERNAL_SYNC || '').trim().toLowerCase() === 'true');
  const extEnabled = optedIn && Boolean(key);
  const now = Date.now();

  const keyFingerprint = key ? `${key.length}:${key.slice(0, 4)}:${key.slice(-4)}` : 'DISABLED';
  if (keyFingerprint !== lastCheckedKeyFingerprint) {
    syncCooldownByYear.clear();
    lastCheckedKeyFingerprint = keyFingerprint;
  }

  // Controlled mock test mode
  if (mockResponse !== undefined) {
    const rawList = (typeof mockResponse === 'object' && mockResponse !== null && Array.isArray(mockResponse.festivals))
      ? mockResponse.festivals
      : [];
    const apiEntries = normalizeFestivalItems(rawList, currentYear, 'api');
    const existingDoc = await Festival.findOne({ year: currentYear }).lean();

    if (apiEntries.length === 0) {
      if (seedBaselineOnFailure) await ensureYearPreparedIfEmpty(currentYear);
      const existing = await fetchFestivals(currentYear);
      externalApiStatus = 'INVALID_RESPONSE';
      lastErrorType = 'INVALID_RESPONSE';
      lastErrorMessage = 'Provider returned zero valid festival dates; offline calendar preserved.';
      return {
        success: false,
        status: existing.status,
        externalApiStatus,
        errorType: lastErrorType,
        error: lastErrorMessage,
        year: currentYear,
        dates: existing.dates,
        extendedDates: existing.extendedDates,
        count: existing.dates.length,
        preservedPrevious: true
      };
    }

    const resolved = resolveYearWithPrecedence({ targetYear: currentYear, existingDoc, apiEntries });
    const syncedNow = new Date();
    externalApiStatus = 'LIVE';
    lastSuccessAt = syncedNow;
    lastAttemptAt = syncedNow;
    lastErrorType = 'NONE';
    lastErrorMessage = null;
    nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);

    await Festival.findOneAndUpdate(
      { year: currentYear },
      {
        $set: {
          year: currentYear,
          dates: resolved.dates,
          extendedDates: resolved.extendedDates,
          festivals: resolved.festivals,
          excludedDates: resolved.excludedDates,
          source: 'ShubhAI Mock / Verified Precedence',
          lastSyncedAt: syncedNow,
          updatedAt: syncedNow
        }
      },
      { upsert: true, new: true }
    );
    notifyCacheInvalidation();
    const yearStatus = computeStatusFromEntries(resolved.festivals, { liveApiSynced: true });

    return {
      success: true,
      status: yearStatus,
      externalApiStatus: 'LIVE',
      errorType: 'NONE',
      year: currentYear,
      dates: resolved.dates,
      extendedDates: resolved.extendedDates,
      festivals: resolved.festivals,
      count: resolved.dates.length,
      preservedPrevious: false,
      lastSuccessAt
    };
  }

  if (inflightSyncByYear.has(currentYear)) {
    return inflightSyncByYear.get(currentYear);
  }

  const runPromise = (async () => {
    lastAttemptAt = new Date(now);

    // Step A: Guarantee offline calculation/verified baseline preparation first (unless intentionally emptied)
    let preparedDoc = await Festival.findOne({ year: currentYear }).lean();
    if ((!preparedDoc || !Array.isArray(preparedDoc.dates) || preparedDoc.dates.length === 0) && seedBaselineOnFailure) {
      const saved = await ensureYearPreparedIfEmpty(currentYear);
      preparedDoc = saved ? (typeof saved.toObject === 'function' ? saved.toObject() : saved) : null;
    }

    // Step B: Stop external ShubhAI API calls completely when external sync is disabled
    if (!extEnabled) {
      const explicitlyEnabledWithoutKey =
        apiKey === undefined &&
        String(process.env.FESTIVAL_EXTERNAL_SYNC || '').trim().toLowerCase() === 'true';
      externalApiStatus = explicitlyEnabledWithoutKey ? 'MISSING_KEY' : 'DISABLED';
      lastErrorType = explicitlyEnabledWithoutKey ? 'MISSING_KEY' : 'NONE';
      lastErrorMessage = explicitlyEnabledWithoutKey
        ? 'FESTIVAL_EXTERNAL_SYNC=true requires a valid FESTIVAL_API_KEY; offline Mathura Panchang active.'
        : null;
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);

      const yearSnap = await fetchFestivals(currentYear);
      const isSupported = yearSnap.count > 0;
      if (isSupported) lastSuccessAt = lastSuccessAt || preparedDoc?.lastSyncedAt || new Date(now);

      return {
        success: isSupported,
        status: yearSnap.status,
        externalSyncEnabled: false,
        externalApiStatus,
        errorType: lastErrorType,
        error: lastErrorMessage,
        year: currentYear,
        dates: yearSnap.dates,
        extendedDates: yearSnap.extendedDates,
        festivals: yearSnap.festivals,
        count: yearSnap.count,
        reviewRequiredCount: yearSnap.reviewRequiredCount || 0,
        preservedPrevious: true
      };
    }

    // Respect per-year cooldown on external requests
    const cooldownEntry = syncCooldownByYear.get(currentYear);
    if (!force && cooldownEntry && now < cooldownEntry.cooldownUntil) {
      const existing = await fetchFestivals(currentYear);
      return {
        success: externalApiStatus === 'LIVE',
        status: existing.status,
        externalSyncEnabled: true,
        externalApiStatus,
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

    // Step C: Optional external API sync (Tier 4)
    try {
      const url = `https://shubh.live/api/v1/panchang/festivals?lat=${LAT}&lon=${LON}&year=${currentYear}`;
      const res = await fetch(url, {
        headers: { 'X-API-Key': key },
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const classified = classifyHttpFailure(res.status, errBody);
        externalApiStatus = classified.errorType;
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
        console.warn(`[festivals integration] ${classified.errorMessage}`);

        const existing = await fetchFestivals(currentYear);
        return {
          success: false,
          status: existing.status,
          externalSyncEnabled: true,
          externalApiStatus,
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
        externalApiStatus = 'INVALID_RESPONSE';
        lastErrorType = 'INVALID_RESPONSE';
        lastErrorMessage = 'Optional Festival API returned invalid JSON; offline Panchang preserved.';
        nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

        const existing = await fetchFestivals(currentYear);
        return {
          success: false,
          status: existing.status,
          externalSyncEnabled: true,
          externalApiStatus,
          errorType: 'INVALID_RESPONSE',
          error: lastErrorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      const apiEntries = (data && Array.isArray(data.festivals))
        ? normalizeFestivalItems(data.festivals, currentYear, 'api')
        : [];
      if (apiEntries.length === 0) {
        externalApiStatus = 'INVALID_RESPONSE';
        lastErrorType = 'INVALID_RESPONSE';
        lastErrorMessage = `Optional Festival API returned zero valid dates for year ${currentYear}; offline Panchang preserved.`;
        nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
        syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

        const existing = await fetchFestivals(currentYear);
        return {
          success: false,
          status: existing.status,
          externalSyncEnabled: true,
          externalApiStatus,
          errorType: 'INVALID_RESPONSE',
          error: lastErrorMessage,
          year: currentYear,
          dates: existing.dates,
          extendedDates: existing.extendedDates,
          count: existing.dates.length,
          preservedPrevious: existing.dates.length > 0
        };
      }

      const existingDoc = await Festival.findOne({ year: currentYear }).lean();
      const resolved = resolveYearWithPrecedence({ targetYear: currentYear, existingDoc, apiEntries });
      const syncedNow = new Date();
      externalApiStatus = 'LIVE';
      lastSuccessAt = syncedNow;
      lastErrorType = 'NONE';
      lastErrorMessage = null;
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
      syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });

      await Festival.findOneAndUpdate(
        { year: currentYear },
        {
          $set: {
            year: currentYear,
            dates: resolved.dates,
            extendedDates: resolved.extendedDates,
            festivals: resolved.festivals,
            excludedDates: resolved.excludedDates,
            source: summarizeYearDocSource(resolved.festivals, true),
            lastSyncedAt: syncedNow,
            updatedAt: syncedNow
          }
        },
        { upsert: true, new: true }
      );
      notifyCacheInvalidation();

      const liveStatus = computeStatusFromEntries(resolved.festivals, { liveApiSynced: true });
      return {
        success: true,
        status: liveStatus,
        externalSyncEnabled: true,
        externalApiStatus: 'LIVE',
        errorType: 'NONE',
        year: currentYear,
        dates: resolved.dates,
        extendedDates: resolved.extendedDates,
        festivals: resolved.festivals,
        count: resolved.dates.length,
        preservedPrevious: false,
        lastSuccessAt
      };
    } catch (err) {
      externalApiStatus = 'NETWORK_ERROR';
      lastErrorType = 'NETWORK_ERROR';
      lastErrorMessage = `${err.message || 'Network failure'}; offline Mathura Panchang active.`;
      nextRefreshAt = new Date(now + ADMIN_COOLDOWN_MS);
      syncCooldownByYear.set(currentYear, { attemptedAt: now, cooldownUntil: now + ADMIN_COOLDOWN_MS });
      console.warn('[festivals integration] Optional API sync failed:', err.message);

      const existing = await fetchFestivals(currentYear);
      return {
        success: false,
        status: existing.status,
        externalSyncEnabled: true,
        externalApiStatus,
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
      await ensureYearPreparedIfEmpty(y);
    }
  }
}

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

  const cleanName = (name && String(name).trim()) || prevForDate?.name || inferred.name || 'Mandir Parv / Festival';
  const entry = {
    date: dateStr,
    name: cleanName,
    festivalNames: prevForDate?.festivalNames?.length && cleanName === prevForDate.name ? prevForDate.festivalNames : [cleanName],
    crowdImpact,
    extendedHours,
    slotCapacity,
    source: 'admin',
    needsReview: false,
    reviewReason: null,
    approvedBy: options?.approvedBy || null,
    approvedAt: options?.approvedBy ? new Date() : null,
    calculationNote: prevForDate?.calculationNote || null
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

async function updateFestivalDate({ oldDate, date, name, year, crowdImpact, extendedHours, slotCapacity, approvedBy } = {}) {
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

  return addFestivalDate(newDate, targetYear, name, { crowdImpact, extendedHours, slotCapacity, approvedBy });
}

async function approveFestivalDate({ date, year, approvedBy = 'admin', approveAll = false, approveCalculated = false, applySuggestedHours = true } = {}) {
  const targetYear = Number(year || (date ? String(date).slice(0, 4) : getCurrentKolkataYear()));
  const doc = await Festival.findOne({ year: targetYear });
  if (!doc || !Array.isArray(doc.festivals) || doc.festivals.length === 0) {
    throw new Error(`No festival records found for year ${targetYear}.`);
  }

  const now = new Date();
  let updatedCount = 0;

  doc.festivals = doc.festivals.map(raw => {
    const entry = normalizeEntryObject(raw, raw?.source || 'calculated');
    const matchesTarget = approveCalculated
      ? (entry.source === 'calculated' || entry.needsReview)
      : (approveAll ? entry.needsReview : entry.date === date);

    if (matchesTarget) {
      updatedCount++;
      const activatedExt = applySuggestedHours
        ? Boolean(entry.extendedHours || entry.suggestedExtendedHours)
        : Boolean(entry.extendedHours);
      const activatedCap = applySuggestedHours
        ? (entry.slotCapacity ?? entry.suggestedSlotCapacity ?? null)
        : (entry.slotCapacity ?? null);
      return {
        ...entry,
        extendedHours: activatedExt,
        slotCapacity: activatedCap,
        source: 'admin',
        needsReview: false,
        reviewReason: null,
        approvedBy: String(approvedBy || 'admin'),
        approvedAt: now
      };
    }
    return entry;
  });

  if (updatedCount === 0) {
    throw new Error(approveAll ? `No pending review items for ${targetYear}.` : `Festival date ${date} not found in ${targetYear}.`);
  }

  doc.extendedDates = doc.festivals.filter(f => Boolean(f.extendedHours)).map(f => f.date).sort();
  doc.source = summarizeYearDocSource(doc.festivals, false);
  doc.updatedAt = now;
  doc.markModified('festivals');
  await doc.save();

  notifyCacheInvalidation();
  return fetchFestivals(targetYear);
}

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

async function getHealthStatus() {
  const docs = await Festival.find({}).sort({ year: 1 }).lean();
  const allEntries = [];
  const yearsSummary = docs.map(d => {
    const entries = (Array.isArray(d.festivals) && d.festivals.length > 0 ? d.festivals : (d.dates || []))
      .map(x => normalizeEntryObject(x, 'verified_baseline'));
    allEntries.push(...entries);
    const reviewCount = entries.filter(e => e.needsReview && e.source !== 'admin').length;
    return {
      year: d.year,
      count: Array.isArray(d.dates) ? d.dates.length : 0,
      extendedCount: Array.isArray(d.extendedDates) ? d.extendedDates.length : 0,
      adminOverrideCount: entries.filter(f => f.source === 'admin').length,
      reviewRequiredCount: reviewCount,
      status: computeStatusFromEntries(entries, {
        liveApiSynced: isExternalSyncEnabled() && externalApiStatus === 'LIVE' && String(d.source || '').includes('ShubhAI')
      }),
      source: d.source || 'mongodb',
      updatedAt: d.updatedAt || null,
      lastSyncedAt: d.lastSyncedAt || null
    };
  });

  const availableYears = yearsSummary.filter(y => y.count > 0).map(y => y.year);
  const totalFestivalDates = yearsSummary.reduce((sum, y) => sum + y.count, 0);
  const verifiedCount = allEntries.filter(e => ['admin', 'verified_baseline', 'verified_regional'].includes(e.source)).length;
  const calculatedCount = allEntries.filter(e => e.source === 'calculated').length;
  const reviewRequiredEntries = allEntries
    .filter(e => e.needsReview && e.source !== 'admin')
    .map(e => ({ date: e.date, name: e.name, reviewReason: e.reviewReason }));

  const extEnabled = isExternalSyncEnabled();
  const explicitEnableWithoutKey =
    String(process.env.FESTIVAL_EXTERNAL_SYNC || '').trim().toLowerCase() === 'true' && !extEnabled;
  const errInfo = getErrorInfo();
  const overallStatus = computeStatusFromEntries(allEntries, {
    liveApiSynced: extEnabled && externalApiStatus === 'LIVE' && docs.some(d => String(d.source || '').includes('ShubhAI'))
  });
  const latestUpdate = yearsSummary
    .map(y => y.lastSyncedAt || y.updatedAt)
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a))[0] || null;

  return {
    status: overallStatus,
    externalSyncEnabled: extEnabled,
    externalApiStatus: extEnabled ? externalApiStatus : (explicitEnableWithoutKey ? 'MISSING_KEY' : 'DISABLED'),
    errorType: errInfo.errorType,
    errorMessage: errInfo.errorMessage,
    calculationSource: 'Verified Mathura Baselines (2026-2028) + Offline VSOP87 Panchang (@ishubhamx/panchangam-js)',
    lastSuccessAt: lastSuccessAt || latestUpdate,
    lastAttemptAt,
    nextScheduledRefresh: nextRefreshAt || new Date(Date.now() + ADMIN_COOLDOWN_MS),
    availableYears,
    totalFestivalDates,
    verifiedCount,
    calculatedCount,
    reviewRequiredCount: reviewRequiredEntries.length,
    reviewRequiredEntries,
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
  ensureYearBaselineIfEmpty: ensureYearPreparedIfEmpty,
  ensureYearPreparedIfEmpty,
  addFestivalDate,
  updateFestivalDate,
  approveFestivalDate,
  removeFestivalDate,
  inferFestivalMetadata,
  getKnownFestivalName,
  isValidRealDateForYear,
  isExternalSyncEnabled,
  resetIntegrationState,
  registerCacheInvalidator,
  VERIFIED_FESTIVAL_BASELINES,
  VERIFIED_REGIONAL_MAP,
  BASELINE_FESTIVALS
};
