/**
 * slotsEngine.js — Single source of truth for temple slot rules, Asia/Kolkata boundaries,
 *                  and separately configurable extended-hours / special capacities.
 *
 * Rules:
 *   - Extended Festival Schedule (extendedHours = true):
 *       7 AM to 2 AM (next civil day), default capacity 784, prefix 'f' (19 slots).
 *       Hours 0 (12 AM - 1 AM) and 1 (1 AM - 2 AM) belong to the previous festival service date
 *       and therefore resolve to `serviceDate + 1 day` in Asia/Kolkata (+05:30).
 *   - Normal Schedule (extendedHours = false):
 *       Default capacity 370 (or custom configured slotCapacity), prefix 'n'.
 *       Summer (Apr-Sep, months 4..9): 5 AM - 11 AM (5..10), 4 PM - 8 PM (16..19).
 *       Winter (Jan-Mar, Oct-Dec):     5 AM - 11 AM (5..10), 3 PM - 8 PM (15..19).
 *   - onlineLimit: Math.floor(capacity * 0.65) computed dynamically in code.
 *   - Lifecycle policies (Asia/Kolkata):
 *       * upcoming (`now < startMs`): online & counter booking open; visit not started.
 *       * active   (`startMs <= now < endMs`): visit window currently running; gate entry &
 *                  counter walk-in valid; advance online cutoff has passed.
 *       * expired  (`now >= endMs`): slot duration completely ended (isSlotPast === true).
 */

const Festival = require('../models/Festival');
const Config = require('../models/Config');
const festivalsIntegration = require('../integrations/festivals');

const ONLINE_RATIO = 0.65;
const DEFAULT_NORMAL_CAPACITY = 370;
const DEFAULT_FESTIVAL_CAPACITY = 784;
const IST_OFFSET_SEC = 19800; // +05:30 Asia/Kolkata
const IST_OFFSET_MS = IST_OFFSET_SEC * 1000;

let festivalCache = {
  dates: null,
  extendedDates: null,
  namesByDate: null,
  detailsByDate: null,
  years: null,
  fetchedAt: 0
};
const CACHE_TTL_MS = 300 * 1000;

function invalidateFestivalCache() {
  festivalCache = {
    dates: null,
    extendedDates: null,
    namesByDate: null,
    detailsByDate: null,
    years: null,
    fetchedAt: 0
  };
}

festivalsIntegration.registerCacheInvalidator(invalidateFestivalCache);

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

async function loadFestivalSnapshot(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && festivalCache.dates && (now - festivalCache.fetchedAt < CACHE_TTL_MS)) {
    return festivalCache;
  }

  try {
    const docs = await Festival.find({}).sort({ year: 1 }).lean();
    const dates = [];
    const extendedSet = new Set();
    const namesByDate = {};
    const detailsByDate = {};
    const years = [];

    if (docs && docs.length > 0) {
      for (const fest of docs) {
        if (fest.year) years.push(fest.year);
        const docExtendedSet = new Set(Array.isArray(fest.extendedDates) ? fest.extendedDates : []);
        const entryMap = new Map();

        if (Array.isArray(fest.festivals)) {
          for (const item of fest.festivals) {
            if (item && item.date) {
              entryMap.set(item.date, item);
            }
          }
        }

        const docDates = Array.isArray(fest.dates) ? fest.dates : [];
        for (const d of docDates) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
          dates.push(d);

          const storedEntry = entryMap.get(d);
          const inferred = typeof festivalsIntegration.inferFestivalMetadata === 'function'
            ? festivalsIntegration.inferFestivalMetadata(storedEntry?.name || null, d)
            : { name: storedEntry?.name || 'Mandir Parv / Festival', crowdImpact: 'major', extendedHours: false, slotCapacity: null };

          const name = (storedEntry?.name && storedEntry.name.trim()) || inferred.name;
          const festivalNames = Array.isArray(storedEntry?.festivalNames) && storedEntry.festivalNames.length > 0
            ? storedEntry.festivalNames
            : [name];
          const crowdImpact = storedEntry?.crowdImpact || inferred.crowdImpact;
          const entrySource = storedEntry?.source || fest.source || 'verified_baseline';
          const isNeedsReview = Boolean(storedEntry?.needsReview && entrySource !== 'admin');
          // Unverified / review-pending dates never alter operational hours or booking capacities automatically
          const isApprovedScheduleSource = ['admin', 'verified_baseline', 'verified_regional', 'config'].includes(entrySource) ||
            String(fest.source || '').includes('Verified');
          const rawExtended = storedEntry && typeof storedEntry.extendedHours === 'boolean'
            ? storedEntry.extendedHours
            : (docExtendedSet.size > 0 ? docExtendedSet.has(d) : Boolean(inferred.extendedHours));
          const extendedHours = (isApprovedScheduleSource && !isNeedsReview) ? rawExtended : false;
          const rawCap = (storedEntry && Number.isFinite(Number(storedEntry.slotCapacity)) && Number(storedEntry.slotCapacity) > 0)
            ? Number(storedEntry.slotCapacity)
            : (inferred.slotCapacity || null);
          const slotCapacity = (isApprovedScheduleSource && !isNeedsReview) ? rawCap : null;

          if (!namesByDate[d]) namesByDate[d] = name;
          if (extendedHours) extendedSet.add(d);

          detailsByDate[d] = {
            date: d,
            name,
            festivalNames,
            crowdImpact,
            extendedHours,
            slotCapacity,
            suggestedExtendedHours: Boolean(storedEntry?.suggestedExtendedHours || rawExtended),
            suggestedSlotCapacity: storedEntry?.suggestedSlotCapacity ?? rawCap,
            source: entrySource,
            needsReview: isNeedsReview,
            reviewReason: entrySource !== 'admin' ? (storedEntry?.reviewReason || null) : null,
            approvedBy: storedEntry?.approvedBy || null
          };
        }
      }
    }

    if (dates.length === 0) {
      const doc = await Config.findOne({ key: 'festivals' }).lean();
      const legacyDates = doc && Array.isArray(doc.value?.dates) ? doc.value.dates : [];
      if (doc && doc.value?.year) years.push(doc.value.year);
      for (const d of legacyDates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        dates.push(d);
        const meta = typeof festivalsIntegration.inferFestivalMetadata === 'function'
          ? festivalsIntegration.inferFestivalMetadata(null, d)
          : { name: 'Mandir Parv / Festival', crowdImpact: 'major', extendedHours: true, slotCapacity: null };
        namesByDate[d] = meta.name;
        if (meta.extendedHours) extendedSet.add(d);
        detailsByDate[d] = {
          date: d,
          name: meta.name,
          festivalNames: [meta.name],
          crowdImpact: meta.crowdImpact,
          extendedHours: meta.extendedHours,
          slotCapacity: meta.slotCapacity || null,
          source: doc?.source || 'config',
          needsReview: false,
          reviewReason: null,
          approvedBy: null
        };
      }
    }

    const uniqueDates = Array.from(new Set(dates)).sort();
    festivalCache = {
      dates: uniqueDates,
      extendedDates: Array.from(extendedSet).sort(),
      namesByDate,
      detailsByDate,
      years: Array.from(new Set(years)).sort((a, b) => a - b),
      fetchedAt: now
    };
    return festivalCache;
  } catch (err) {
    console.warn('[slotsEngine] Failed to read festival dates from DB, using fallback cache:', err.message);
    return {
      dates: festivalCache.dates || [],
      extendedDates: festivalCache.extendedDates || [],
      namesByDate: festivalCache.namesByDate || {},
      detailsByDate: festivalCache.detailsByDate || {},
      years: festivalCache.years || [],
      fetchedAt: festivalCache.fetchedAt || now
    };
  }
}

async function getFestivalDates(forceRefresh = false) {
  const snap = await loadFestivalSnapshot(forceRefresh);
  return snap.dates;
}

async function getFestivalDetailsMap(forceRefresh = false) {
  const snap = await loadFestivalSnapshot(forceRefresh);
  return {
    dates: snap.dates,
    extendedDates: snap.extendedDates,
    namesByDate: snap.namesByDate,
    detailsByDate: snap.detailsByDate,
    years: snap.years
  };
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

/**
 * Asia/Kolkata date and time helper (deterministic UTC+05:30 offset across any OS TZ).
 */
function getKolkataTime(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const currentHour = ist.getUTCHours();
  const currentMinute = ist.getUTCMinutes();
  const todayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const kolkataDate = new Date(nowMs);
  return {
    todayStr,
    currentHour,
    currentMinute,
    currentYear: year,
    currentMonth: month,
    nowMs,
    kolkataDate
  };
}

/**
 * Compute slot definitions for a service date.
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {boolean|object} scheduleOption - boolean for extendedHours, or { extendedHours, slotCapacity }
 * @param {number|null} explicitCapacity - optional custom slot capacity override
 */
function getSlotDefinitions(dateStr, scheduleOption = false, explicitCapacity = null) {
  const opts = typeof scheduleOption === 'object' && scheduleOption !== null
    ? scheduleOption
    : { extendedHours: Boolean(scheduleOption), slotCapacity: explicitCapacity };

  const isFestival = Boolean(opts.extendedHours);
  const overrideCap = explicitCapacity != null
    ? Number(explicitCapacity)
    : (opts.slotCapacity != null ? Number(opts.slotCapacity) : null);

  let hours;
  let prefix;
  let capacity;

  if (isFestival) {
    // 7 AM to 11 PM (7..23) + midnight 12 AM (0) + 1 AM (1) -> closes at 2 AM next day
    hours = [...range(7, 23), 0, 1];
    prefix = 'f';
    capacity = (Number.isFinite(overrideCap) && overrideCap > 0) ? Math.round(overrideCap) : DEFAULT_FESTIVAL_CAPACITY;
  } else {
    const month = parseInt(dateStr.split('-')[1], 10);
    const isSummer = (month >= 4 && month <= 9);
    hours = [...range(5, 10), ...range(isSummer ? 16 : 15, 19)];
    prefix = 'n';
    capacity = (Number.isFinite(overrideCap) && overrideCap > 0) ? Math.round(overrideCap) : DEFAULT_NORMAL_CAPACITY;
  }

  const onlineLimit = Math.floor(capacity * ONLINE_RATIO);
  const counterLimit = capacity - onlineLimit;

  return hours.map((h, i) => {
    const nextH = (h + 1) % 24;
    const slotCode = `${prefix}_slot${i + 1}`;
    const isMidnightSpillover = isFestival && h < 7;
    return {
      slotCode,
      slotId: slotCode,
      label: `${fmtHour(h)} - ${fmtHour(nextH)}`,
      hour: h,
      capacity,
      onlineLimit,
      onlineCapacity: onlineLimit,
      counterLimit,
      counterCapacity: counterLimit,
      isFestival,
      extendedHours: isFestival,
      isMidnightSpillover,
      serviceDate: dateStr,
      civilDate: isMidnightSpillover ? addDaysToDateStr(dateStr, 1) : dateStr
    };
  });
}

/**
 * Look up slot definition metadata cleanly from a slotId (`f_slot18`, `n_slot2`, etc.)
 * even if the date's festival mode has since changed.
 */
function resolveSlotDefById(dateStr, slotId) {
  if (!dateStr || !slotId) return null;
  const str = String(slotId).trim();
  const preferExtended = str.startsWith('f_');
  const primary = getSlotDefinitions(dateStr, preferExtended).find(s => s.slotId === str);
  if (primary) return primary;
  return getSlotDefinitions(dateStr, !preferExtended).find(s => s.slotId === str) || null;
}

/**
 * Resolve exact Asia/Kolkata start & end UTC epoch timestamps for a service-date slot.
 */
function getSlotTimeBounds(dateStr, slotDef) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !slotDef || typeof slotDef.hour !== 'number') {
    return null;
  }

  const slotCode = String(slotDef.slotCode || slotDef.slotId || '');
  const hour = Number(slotDef.hour);
  const isExtendedSlot = Boolean(slotDef.isFestival || slotDef.extendedHours || slotCode.startsWith('f_'));
  const isMidnightSpillover = isExtendedSlot && hour >= 0 && hour < 7;
  const civilDateStr = isMidnightSpillover ? addDaysToDateStr(dateStr, 1) : dateStr;

  const baseMidnightIstMs = Date.parse(`${dateStr}T00:00:00+05:30`);
  const startMs = baseMidnightIstMs + ((isMidnightSpillover ? 24 : 0) + hour) * 3600000;
  const endMs = startMs + 3600000;

  return {
    serviceDateStr: dateStr,
    civilDateStr,
    isMidnightSpillover,
    startMs,
    endMs,
    bookingCutoffMs: startMs,
    startIsoIst: new Date(startMs + IST_OFFSET_MS).toISOString().replace('Z', '+05:30'),
    endIsoIst: new Date(endMs + IST_OFFSET_MS).toISOString().replace('Z', '+05:30')
  };
}

/**
 * Extract epoch ms corresponding to the current IST instant from modern OR legacy kolkataTime args.
 */
function resolveKolkataNowMs(kolkataTime, legacyHour) {
  if (typeof kolkataTime === 'string') {
    const hr = legacyHour != null ? Number(legacyHour) : 0;
    return Date.parse(`${kolkataTime}T${String(hr).padStart(2, '0')}:00:00+05:30`);
  }

  if (typeof kolkataTime === 'number' && Number.isFinite(kolkataTime)) {
    return kolkataTime;
  }

  if (!kolkataTime || typeof kolkataTime !== 'object') {
    return getKolkataTime().nowMs;
  }

  if (typeof kolkataTime.nowMs === 'number' && Number.isFinite(kolkataTime.nowMs)) {
    return kolkataTime.nowMs;
  }

  if (kolkataTime.kolkataDate instanceof Date && !Number.isNaN(kolkataTime.kolkataDate.getTime())) {
    const ms = kolkataTime.kolkataDate.getTime();
    const istView = new Date(ms + IST_OFFSET_MS);
    const istDateStr = `${istView.getUTCFullYear()}-${String(istView.getUTCMonth() + 1).padStart(2, '0')}-${String(istView.getUTCDate()).padStart(2, '0')}`;
    const istHour = istView.getUTCHours();
    if (!kolkataTime.todayStr || (istDateStr === kolkataTime.todayStr && (kolkataTime.currentHour == null || istHour === kolkataTime.currentHour))) {
      return ms;
    }
  }

  if (kolkataTime.todayStr && /^\d{4}-\d{2}-\d{2}$/.test(kolkataTime.todayStr)) {
    const hr = kolkataTime.currentHour != null ? Number(kolkataTime.currentHour) : 0;
    const min = kolkataTime.currentMinute != null ? Number(kolkataTime.currentMinute) : 0;
    return Date.parse(`${kolkataTime.todayStr}T${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+05:30`);
  }

  return getKolkataTime().nowMs;
}

/**
 * Evaluate complete slot lifecycle distinguishing:
 * - bookingCutoff (advance online booking closes at slot start)
 * - activeVisit (startMs <= now < endMs — active darshan hour, gate entry & counter valid)
 * - expired (now >= endMs — slot ended)
 */
function evaluateSlotLifecycle(dateStr, slotDef, kolkataTime = getKolkataTime(), legacyHour = undefined) {
  const bounds = getSlotTimeBounds(dateStr, slotDef);
  const nowMs = resolveKolkataNowMs(kolkataTime, legacyHour);

  if (!bounds) {
    const fallbackToday = typeof kolkataTime === 'string' ? kolkataTime : (kolkataTime?.todayStr || getKolkataTime().todayStr);
    const expired = dateStr < fallbackToday;
    return {
      serviceDateStr: dateStr,
      civilDateStr: dateStr,
      isMidnightSpillover: false,
      startMs: null,
      endMs: null,
      bookingCutoffMs: null,
      nowMs,
      phase: expired ? 'expired' : 'upcoming',
      isUpcoming: !expired,
      isActiveVisit: false,
      isBookingCutoffPassed: expired,
      isOnlineBookingClosed: expired,
      isCounterBookingOpen: !expired,
      isEntryAllowed: !expired,
      isExpired: expired
    };
  }

  const isExpired = nowMs >= bounds.endMs;
  const isActiveVisit = nowMs >= bounds.startMs && nowMs < bounds.endMs;
  const isUpcoming = nowMs < bounds.startMs;
  const isBookingCutoffPassed = nowMs >= bounds.bookingCutoffMs;

  return {
    ...bounds,
    nowMs,
    phase: isExpired ? 'expired' : (isActiveVisit ? 'active' : 'upcoming'),
    isUpcoming,
    isActiveVisit,
    isBookingCutoffPassed,
    isOnlineBookingClosed: isBookingCutoffPassed,
    isCounterBookingOpen: !isExpired,
    isEntryAllowed: !isExpired,
    isExpired
  };
}

/**
 * Whether a slot's visit duration has completely expired (true only once now >= endMs).
 * During an active midnight slot (e.g. 00:30 AM IST for 12 AM - 1 AM on previous service date),
 * returns false because the slot is currently active until 01:00 AM IST.
 */
function isSlotPast(dateStr, slotDef, kolkataTime = getKolkataTime(), legacyHour = undefined) {
  return evaluateSlotLifecycle(dateStr, slotDef, kolkataTime, legacyHour).isExpired;
}

/**
 * Whether booking cutoff has closed for a specific channel ('online' closes at startMs,
 * 'counter' walk-in stays open through active visit until endMs).
 */
function isSlotBookingClosed(dateStr, slotDef, kolkataTime = getKolkataTime(), options = {}) {
  const lifecycle = evaluateSlotLifecycle(dateStr, slotDef, kolkataTime);
  const channel = options?.channel === 'counter' ? 'counter' : 'online';
  return channel === 'counter' ? !lifecycle.isCounterBookingOpen : lifecycle.isOnlineBookingClosed;
}

/**
 * Whether a booking's visitDate still has active/upcoming slots at the current IST time
 * (critical after 00:00..01:59 IST when yesterday's extended festival midnight slots are still live).
 */
function isDateFullyPast(dateStr, hasExtendedHours = false, kolkataTime = getKolkataTime()) {
  const todayStr = typeof kolkataTime === 'string'
    ? kolkataTime
    : (kolkataTime?.todayStr || getKolkataTime(resolveKolkataNowMs(kolkataTime)).todayStr);

  if (dateStr >= todayStr) return false;
  if (!hasExtendedHours) return true;

  // Check if any midnight slot (0..1 AM) on this previous festival service date is still not expired
  const prevServiceDay = addDaysToDateStr(todayStr, -1);
  if (dateStr !== prevServiceDay) return true;

  const festSlots = getSlotDefinitions(dateStr, true);
  return festSlots.every(s => isSlotPast(dateStr, s, kolkataTime));
}

module.exports = {
  ONLINE_RATIO,
  DEFAULT_NORMAL_CAPACITY,
  DEFAULT_FESTIVAL_CAPACITY,
  IST_OFFSET_SEC,
  IST_OFFSET_MS,
  addDaysToDateStr,
  fmtHour,
  getFestivalDates,
  getFestivalDetailsMap,
  invalidateFestivalCache,
  getKolkataTime,
  getSlotDefinitions,
  resolveSlotDefById,
  getSlotTimeBounds,
  evaluateSlotLifecycle,
  isSlotPast,
  isSlotBookingClosed,
  isDateFullyPast
};
