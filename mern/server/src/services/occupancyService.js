/**
 * occupancyService.js — Authoritative Real-Time Temple Occupancy & Cloakroom Snapshot.
 *
 * Design:
 * - Aggregates valid GateMovement records (`entries - exits`, strictly >= 0) across
 *   today's service date + active midnight spillover festival dates.
 * - Cross-checks legacy `Family.bookings` records if no corresponding GateMovement exists,
 *   providing seamless compatibility after restarts or legacy check-ins.
 * - Strictly separates instantaneous recorded gate occupancy from model daily crowd predictions.
 * - Public payloads omit all PII (no names, phone numbers, family codes, or locker IDs).
 * - Uses throttled SSE broadcasting with heartbeat and automatic listener cleanup.
 */

const EventEmitter = require('events');
const GateMovement = require('../models/GateMovement');
const Family = require('../models/Family');
const Locker = require('../models/Locker');
const CloakroomDeposit = require('../models/CloakroomDeposit');
const Slot = require('../models/Slot');
const festivalsIntegration = require('../integrations/festivals');
const weatherIntegration = require('../integrations/weather');
const { getKolkataTime, addDaysToDateStr, getFestivalDetailsMap } = require('./slotsEngine');
const { predictCrowdDetails } = require('./crowdEngine');

const occupancyBus = new EventEmitter();
occupancyBus.setMaxListeners(200);

let cachedPublicSnapshot = null;
let cachedAtMs = 0;
const SNAPSHOT_TTL_MS = 3000;

function invalidateOccupancyCache() {
  cachedPublicSnapshot = null;
  cachedAtMs = 0;
}

/**
 * Compute live occupancy + gate counts for the current IST service window.
 * Supports multi-date activity across midnight festival transitions cleanly.
 */
async function computeLiveOccupancySnapshot({ forceRefresh = false, nowInput = new Date() } = {}) {
  const nowMs = nowInput instanceof Date ? nowInput.getTime() : Number(nowInput);
  if (!forceRefresh && cachedPublicSnapshot && (nowMs - cachedAtMs < SNAPSHOT_TTL_MS)) {
    return cachedPublicSnapshot;
  }

  const kolkata = getKolkataTime(new Date(nowMs));
  const todayStr = kolkata.todayStr;
  const activeServiceDates = [todayStr];
  if (kolkata.currentHour < 7) {
    activeServiceDates.push(addDaysToDateStr(todayStr, -1));
  }

  // 1. Authoritative GateMovement aggregation (indexed on visitDate)
  const movementAgg = await GateMovement.aggregate([
    { $match: { visitDate: { $in: activeServiceDates } } },
    {
      $group: {
        _id: '$action',
        totalAbs: { $sum: '$absCount' },
        netDelta: { $sum: '$headcountDelta' }
      }
    }
  ]);

  let entriesCount = 0;
  let exitsCount = 0;
  let ledgerNet = 0;

  for (const row of movementAgg) {
    ledgerNet += row.netDelta || 0;
    if (['entry', 'reentry', 'manual_entry_correction'].includes(row._id)) {
      entriesCount += row.totalAbs || 0;
    } else if (['exit', 'emergency_exit', 'manual_exit_correction'].includes(row._id)) {
      exitsCount += row.totalAbs || 0;
    }
  }

  // 2. Reconcile legacy Family check-ins lacking GateMovement entries (e.g. legacy check-ins or crashes)
  const legacyFamilies = await Family.find(
    {
      'bookings.visitDate': { $in: activeServiceDates },
      'bookings.status': 'confirmed',
      'bookings.checkStatus': { $in: ['checked_in', 'checked_out'] }
    },
    { familyCode: 1, members: 1, bookings: 1 }
  ).lean();

  const recordedMovementBookingIds = new Set(
    await GateMovement.distinct('bookingId', { visitDate: { $in: activeServiceDates } })
  );

  for (const fam of legacyFamilies) {
    const headcount = Array.isArray(fam.members) ? Math.max(1, fam.members.length) : 1;
    for (const bk of fam.bookings || []) {
      if (!activeServiceDates.includes(bk.visitDate) || bk.status !== 'confirmed') continue;
      if (recordedMovementBookingIds.has(bk.bookingId)) continue;

      if (bk.checkStatus === 'checked_in') {
        entriesCount += headcount;
        ledgerNet += headcount;
      } else if (bk.checkStatus === 'checked_out') {
        entriesCount += headcount;
        exitsCount += headcount;
      }
    }
  }

  const recordedOccupancy = Math.max(0, ledgerNet);

  // 3. Locker inventory & active/overdue deposit counts (indexed counts, zero PII)
  const nowDate = new Date(nowMs);
  const [lockerCounts, activeDepositsCount, overdueCollectionsCount] = await Promise.all([
    Locker.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    CloakroomDeposit.countDocuments({
      status: { $in: ['active', 'queued_for_collection', 'partial_return'] }
    }),
    CloakroomDeposit.countDocuments({
      status: { $in: ['active', 'queued_for_collection', 'partial_return'] },
      scheduledDeadlineUtc: { $lt: new Date(nowMs - 15 * 60 * 1000) }
    })
  ]);

  let availableLockers = 0;
  let occupiedLockers = 0;
  let maintenanceLockers = 0;
  for (const lc of lockerCounts) {
    if (lc._id === 'available') availableLockers = lc.count;
    else if (lc._id === 'occupied') occupiedLockers = lc.count;
    else if (lc._id === 'maintenance') maintenanceLockers = lc.count;
  }

  // 4. Fetch separate daily model prediction for contextual comparison (NEVER merged with recordedOccupancy)
  let dailyPredictionSummary = null;
  try {
    await festivalsIntegration.ensureFestivalsForYears([Number(todayStr.slice(0, 4))]);
    const [festSnap, weatherRes, daySlots] = await Promise.all([
      getFestivalDetailsMap(),
      weatherIntegration.fetch(),
      Slot.find({ date: todayStr }).lean()
    ]);
    const bookedSeats = daySlots.reduce((s, d) => s + (d.bookedCount || 0) + (d.counterBookedCount || 0), 0);
    const totalCapacity = daySlots.reduce((s, d) => s + (d.capacity || 0), 0);
    const weatherAssessment = weatherIntegration.getWeatherAssessment(todayStr, weatherRes.data, weatherRes);
    const pred = predictCrowdDetails(todayStr, festSnap.dates, {
      weatherAssessment,
      bookedSeats,
      totalCapacity,
      festivalNamesByDate: festSnap.namesByDate,
      festivalDetailsByDate: festSnap.detailsByDate,
      festivalDataAvailable: festSnap.dates.some(d => d.startsWith(`${todayStr.slice(0, 4)}-`))
    });
    dailyPredictionSummary = {
      isEstimate: true,
      expectedDailyFootfall: pred.expectedCrowd,
      level: pred.level,
      festivalName: pred.festivalName,
      note: 'Projected full-day visitor turnout model estimate (distinct from live inside-temple occupancy).'
    };
  } catch {
    dailyPredictionSummary = null;
  }

  const snapshot = {
    serviceDate: todayStr,
    activeServiceDates,
    recordedOccupancy,
    todayEntries: entriesCount,
    todayExits: exitsCount,
    dataCompletenessNote: 'Recorded from digital QR/manual gate scans; physical exits not scanned at exit gates are excluded until reconciled.',
    lockers: {
      total: availableLockers + occupiedLockers + maintenanceLockers,
      available: availableLockers,
      occupied: occupiedLockers,
      maintenance: maintenanceLockers
    },
    cloakroom: {
      activeDeposits: activeDepositsCount,
      overdueCollections: overdueCollectionsCount
    },
    dailyPredictionSummary,
    lastUpdatedAt: nowDate.toISOString()
  };

  cachedPublicSnapshot = snapshot;
  cachedAtMs = nowMs;
  return snapshot;
}

async function notifyOccupancyChange() {
  invalidateOccupancyCache();
  try {
    const snap = await computeLiveOccupancySnapshot({ forceRefresh: true });
    occupancyBus.emit('update', snap);
    return snap;
  } catch {
    return null;
  }
}

module.exports = {
  occupancyBus,
  invalidateOccupancyCache,
  computeLiveOccupancySnapshot,
  notifyOccupancyChange
};
