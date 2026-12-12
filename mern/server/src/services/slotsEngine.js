/**
 * slotsEngine.js — Single source of truth for temple slot rules and timing.
 *
 * Rules:
 *   - Festival days: 7 AM to 2 AM (next day), capacity 784, prefix 'f' (19 slots).
 *   - Normal days: capacity 370, prefix 'n'.
 *     - Summer (Apr-Sep, months 4..9): 5 AM - 11 AM (5..10), 4 PM - 8 PM (16..19).
 *     - Winter (Jan-Mar, Oct-Dec): 5 AM - 11 AM (5..10), 3 PM - 8 PM (15..19).
 *   - onlineLimit: floor(capacity * 0.65) computed dynamically in code (never stored).
 *   - All times evaluated in Asia/Kolkata timezone.
 */

const Festival = require('../models/Festival');
const Config = require('../models/Config');

const ONLINE_RATIO = 0.65;
const DEFAULT_NORMAL_CAPACITY = 370;
const DEFAULT_FESTIVAL_CAPACITY = 784;

let festivalCache = { dates: null, fetchedAt: 0 };
const CACHE_TTL_MS = 300 * 1000;

function invalidateFestivalCache() {
  festivalCache = { dates: null, fetchedAt: 0 };
}

async function getFestivalDates(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && festivalCache.dates && (now - festivalCache.fetchedAt < CACHE_TTL_MS)) {
    return festivalCache.dates;
  }

  try {
    // 1. Check dedicated Festival model first
    const festivals = await Festival.find({});
    let dates = [];
    if (festivals && festivals.length > 0) {
      for (const fest of festivals) {
        if (Array.isArray(fest.dates)) {
          dates.push(...fest.dates);
        }
      }
    }

    // 2. Fallback to Config document
    if (dates.length === 0) {
      const doc = await Config.findOne({ key: 'festivals' });
      dates = (doc && Array.isArray(doc.value?.dates)) ? doc.value.dates : [];
    }

    const uniqueDates = Array.from(new Set(dates)).sort();
    festivalCache = { dates: uniqueDates, fetchedAt: now };
    return uniqueDates;
  } catch (err) {
    console.warn('[slotsEngine] Failed to read festival dates from DB, using fallback cache:', err.message);
    return festivalCache.dates || [];
  }
}

function range(start, end) {
  const arr = [];
  for (let i = start; i <= end; i++) arr.push(i);
  return arr;
}

function fmtHour(h) {
  const hr = (h % 12) || 12;
  const ampm = (h % 24 < 12) ? 'AM' : 'PM';
  return `${hr} ${ampm}`;
}

// Asia/Kolkata date and time helper
function getKolkataTime() {
  const now = new Date();
  const kolkataStr = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
  const kolkataDate = new Date(kolkataStr);
  const year = kolkataDate.getFullYear();
  const month = String(kolkataDate.getMonth() + 1).padStart(2, '0');
  const day = String(kolkataDate.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;
  const currentHour = kolkataDate.getHours();
  return { todayStr, currentHour, kolkataDate };
}

function getSlotDefinitions(dateStr, isFestival) {
  let hours;
  let prefix;
  let capacity;

  if (isFestival) {
    // 7 AM to 11 PM (7..23) + midnight 12 AM (0) + 1 AM (1) -> closes at 2 AM
    hours = [...range(7, 23), 0, 1];
    prefix = 'f';
    capacity = DEFAULT_FESTIVAL_CAPACITY;
  } else {
    const month = parseInt(dateStr.split('-')[1], 10);
    const isSummer = (month >= 4 && month <= 9); // Summer: Apr-Sep (4..9)
    hours = [...range(5, 10), ...range(isSummer ? 16 : 15, 19)];
    prefix = 'n';
    capacity = DEFAULT_NORMAL_CAPACITY;
  }

  // Dynamic computation of online quota (not stored in DB)
  const onlineLimit = Math.floor(capacity * ONLINE_RATIO);
  const counterLimit = capacity - onlineLimit;

  return hours.map((h, i) => {
    const nextH = (h + 1) % 24;
    const slotCode = `${prefix}_slot${i + 1}`;
    return {
      slotCode,
      slotId: slotCode, // alias
      label: `${fmtHour(h)} - ${fmtHour(nextH)}`,
      hour: h,
      capacity,
      onlineLimit,
      onlineCapacity: onlineLimit, // alias
      counterLimit,
      counterCapacity: counterLimit, // alias
      isFestival: !!isFestival
    };
  });
}

function isSlotPast(dateStr, slotDef, kolkataTime = getKolkataTime()) {
  const { todayStr, currentHour, kolkataDate } = kolkataTime;

  if (dateStr < todayStr) {
    // Dates strictly in the past are always closed
    return true;
  }

  if (dateStr > todayStr) {
    // Future dates are not closed
    return false;
  }

  // If slot is for today:
  if (!slotDef.isFestival) {
    // Normal day: hour must be strictly greater than current hour
    return slotDef.hour <= currentHour;
  }

  // Festival day:
  if (slotDef.hour >= 7) {
    return slotDef.hour <= currentHour;
  }

  // Festival midnight slots (hours 0 and 1) take place late tonight after midnight,
  // so during daytime on festival day, they are not past yet.
  return false;
}

module.exports = {
  ONLINE_RATIO,
  DEFAULT_NORMAL_CAPACITY,
  DEFAULT_FESTIVAL_CAPACITY,
  fmtHour,
  getFestivalDates,
  invalidateFestivalCache,
  getKolkataTime,
  getSlotDefinitions,
  isSlotPast
};
