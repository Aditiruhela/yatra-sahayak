const Slot = require('../models/Slot');
const Family = require('../models/Family');
const festivalsIntegration = require('../integrations/festivals');
const weatherIntegration = require('../integrations/weather');
const {
  getFestivalDetailsMap,
  getSlotDefinitions,
  evaluateSlotLifecycle,
  isDateFullyPast,
  getKolkataTime
} = require('../services/slotsEngine');
const {
  predictCrowdDetails,
  getHourlyBusyness,
  busynessToColor
} = require('../services/crowdEngine');
const { resolveEffectiveSlotLimits } = require('./bookingController');

async function getHistoricalCheckinsByWeekday() {
  try {
    const families = await Family.find({
      'bookings.checkStatus': { $in: ['checked_in', 'checked_out'] }
    })
      .select('members bookings')
      .lean();

    if (!families || families.length === 0) return null;

    const perDateMap = new Map();
    for (const fam of families) {
      const headcount = Math.max(1, Array.isArray(fam.members) ? fam.members.length : 1);
      for (const b of fam.bookings || []) {
        if ((b.checkStatus === 'checked_in' || b.checkStatus === 'checked_out') && /^\d{4}-\d{2}-\d{2}$/.test(b.visitDate)) {
          perDateMap.set(b.visitDate, (perDateMap.get(b.visitDate) || 0) + headcount);
        }
      }
    }

    if (perDateMap.size === 0) return null;

    const byDow = {};
    let totalChecked = 0;
    for (const [dateStr, count] of perDateMap.entries()) {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
      if (!byDow[dow]) byDow[dow] = { sum: 0, sampleDays: 0 };
      byDow[dow].sum += count;
      byDow[dow].sampleDays += 1;
      totalChecked += count;
    }

    const overallAvgCheckedIn = totalChecked / perDateMap.size;
    for (const dow of Object.keys(byDow)) {
      byDow[dow].avgCheckedIn = byDow[dow].sum / byDow[dow].sampleDays;
      byDow[dow].overallAvgCheckedIn = overallAvgCheckedIn;
    }
    return byDow;
  } catch {
    return null;
  }
}

async function getMonthCalendar(req, res) {
  try {
    const kolkata = getKolkataTime();
    const year = parseInt(req.query.year, 10) || kolkata.currentYear;
    const month = parseInt(req.query.month, 10) || kolkata.currentMonth; // 1-12

    if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ error: 'Valid year and month (1-12) required.' });
    }

    // Ensure festival dates are loaded for requested year and adjacent boundary years (Dec <-> Jan rollover)
    const yearsToEnsure = [year];
    if (month === 1) yearsToEnsure.push(year - 1);
    if (month === 12) yearsToEnsure.push(year + 1);
    await festivalsIntegration.ensureFestivalsForYears(yearsToEnsure);

    const [festSnap, weatherRes, monthSlots, historicalByDow] = await Promise.all([
      getFestivalDetailsMap(),
      weatherIntegration.fetch(),
      Slot.find({ date: { $regex: `^${year}-${String(month).padStart(2, '0')}-` } }).lean(),
      getHistoricalCheckinsByWeekday()
    ]);

    const festivalDates = festSnap.dates || [];
    const extendedDates = festSnap.extendedDates || [];
    const namesByDate = festSnap.namesByDate || {};
    const detailsByDate = festSnap.detailsByDate || {};
    const festivalYearInfo = await festivalsIntegration.fetchFestivals(year);
    const festivalDataAvailable = Boolean(festivalYearInfo && festivalYearInfo.count > 0);

    // Aggregate real slot bookings per date for occupancy adjustment (includes both n_slot* & f_slot*)
    const occupancyByDate = new Map();
    for (const slot of monthSlots) {
      const prev = occupancyByDate.get(slot.date) || { booked: 0, capacity: 0 };
      prev.booked += (slot.bookedCount || 0) + (slot.counterBookedCount || 0);
      prev.capacity += (slot.capacity || 0);
      occupancyByDate.set(slot.date, prev);
    }

    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const days = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const hasExtended = extendedDates.includes(dateStr);
      const isPast = isDateFullyPast(dateStr, hasExtended, kolkata);
      const weatherAssessment = weatherIntegration.getWeatherAssessment(dateStr, weatherRes.data, weatherRes);
      const occ = occupancyByDate.get(dateStr) || { booked: 0, capacity: 0 };

      const prediction = predictCrowdDetails(dateStr, festivalDates, {
        weatherAssessment,
        bookedSeats: occ.booked,
        totalCapacity: occ.capacity,
        historicalByDow,
        festivalNamesByDate: namesByDate,
        festivalDetailsByDate: detailsByDate,
        festivalDataAvailable
      });

      const dayMeta = prediction.isFestival ? detailsByDate[dateStr] : null;
      days.push({
        day,
        dateStr,
        isPast,
        isFestival: prediction.isFestival,
        crowdImpact: prediction.crowdImpact,
        hasExtendedHours: prediction.hasExtendedHours,
        slotCapacity: prediction.slotCapacity,
        festivalName: prediction.festivalName,
        festivalNames: dayMeta?.festivalNames || (prediction.festivalName ? [prediction.festivalName] : []),
        needsReview: Boolean(dayMeta?.needsReview),
        reviewReason: dayMeta?.reviewReason || null,
        expectedCrowd: prediction.expectedCrowd,
        isEstimate: true,
        estimateLabel: prediction.estimateLabel,
        level: prediction.level, // 'green' | 'yellow' | 'red'
        weatherMult: prediction.weatherMultiplier,
        weatherSource: prediction.weatherSource,
        occupancyPct: prediction.occupancyPct,
        dataStatus: prediction.dataStatus, // 'live' | 'cached' | 'estimated' | 'incomplete'
        reason: prediction.reason
      });
    }

    const festivalDataStatus = festivalDataAvailable
      ? (festivalYearInfo.status || 'OFFLINE VERIFIED')
      : 'UNAVAILABLE';
    const reviewRequiredCount = festivalYearInfo?.reviewRequiredCount || 0;
    const weatherSuffix = weatherRes.status === 'LIVE'
      ? '5-day window includes live/cached Mathura weather (IST); beyond 5 days uses neutral weather.'
      : 'Weather API unavailable (neutral 1.0x applied).';

    let dataCompletenessNote;
    if (!festivalDataAvailable) {
      dataCompletenessNote = `Festival calendar UNAVAILABLE for ${year} (unsupported horizon; dates are never fabricated). Crowd estimates reflect weekday/weekend and booking occupancy baselines only.`;
    } else if (festivalDataStatus === 'REVIEW REQUIRED') {
      dataCompletenessNote = `Model estimates (not live gate counts). ${year} uses Mathura Panchang calculations (${reviewRequiredCount} date(s) awaiting Admin review). ${weatherSuffix}`;
    } else if (festivalDataStatus === 'CALCULATED' || festivalDataStatus === 'PARTIAL COVERAGE') {
      dataCompletenessNote = `Model estimates (not live gate counts). ${year} reflects Mathura Panchang astronomical calculations & verified regional records. ${weatherSuffix}`;
    } else {
      dataCompletenessNote = `Crowd figures are model estimates (not live gate counts). Verified Mathura calendar active. ${weatherSuffix}`;
    }

    return res.json({
      year,
      month,
      today: kolkata.todayStr,
      isEstimate: true,
      festivalDataStatus,
      festivalSource: festivalYearInfo?.source || 'unavailable',
      calculationEngine: 'Verified Mathura Baselines + Offline Panchang (@ishubhamx/panchangam-js)',
      externalApiStatus: festivalsIntegration.isExternalSyncEnabled?.() ? festivalsIntegration.status() : 'DISABLED',
      reviewRequiredCount,
      festivalCountForYear: festivalYearInfo?.count || 0,
      weatherStatus: weatherRes.status,
      weatherSource: weatherRes.source,
      dataCompletenessNote,
      days
    });
  } catch (err) {
    console.error('[getMonthCalendar] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

async function getDateSlots(req, res) {
  try {
    const { date } = req.query;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Date query parameter is required (YYYY-MM-DD)' });
    }

    const kolkata = getKolkataTime();
    const targetYear = Number(date.slice(0, 4));
    await festivalsIntegration.ensureFestivalsForYears([targetYear]);

    const { dates: festivalDates, extendedDates, namesByDate, detailsByDate } = await getFestivalDetailsMap();
    const isFestival = festivalDates.includes(date);
    const hasExtendedHours = extendedDates.includes(date);
    const meta = detailsByDate[date] || null;
    const customCapacity = meta?.slotCapacity || null;
    const defs = getSlotDefinitions(date, hasExtendedHours, customCapacity);

    const [y, m, d] = date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
    const existingDocs = await Slot.find({ date }).lean();
    const docMap = {};
    for (const doc of existingDocs) {
      docMap[doc.slotId || doc.slotCode] = doc;
    }

    const activeSlotIds = new Set();
    const slots = defs.map(slotDef => {
      activeSlotIds.add(slotDef.slotId);
      const doc = docMap[slotDef.slotId];
      const onlineBooked = doc ? (doc.bookedCount || 0) : 0;
      const counterBooked = doc ? (doc.counterBookedCount || 0) : 0;

      const { effectiveCapacity, effectiveOnlineLimit, effectiveCounterLimit } = resolveEffectiveSlotLimits(slotDef, doc);
      const lifecycle = evaluateSlotLifecycle(date, slotDef, kolkata);

      // Advance online booking cuts off at startMs; counter walk-in stays open until endMs
      const onlineClosed = lifecycle.isOnlineBookingClosed;
      const counterClosed = lifecycle.isExpired;
      const onlineRemaining = onlineClosed ? 0 : Math.max(0, effectiveOnlineLimit - onlineBooked);
      const counterRemaining = counterClosed ? 0 : Math.max(0, effectiveCounterLimit - counterBooked);

      let status = 'green';
      if (onlineClosed) {
        status = 'closed';
      } else if (onlineRemaining <= 0) {
        status = 'full';
      } else if ((onlineRemaining / effectiveOnlineLimit) * 100 < 20) {
        status = 'orange';
      }

      const busynessVal = getHourlyBusyness(dow, slotDef.hour);
      const busynessColor = busynessToColor(busynessVal);

      return {
        slotId: slotDef.slotId,
        label: slotDef.label,
        hour: slotDef.hour,
        capacity: effectiveCapacity,
        onlineCapacity: effectiveOnlineLimit,
        counterCapacity: effectiveCounterLimit,
        bookedCount: onlineBooked,
        counterBookedCount: counterBooked,
        onlineRemaining,
        counterRemaining,
        status, // 'green' | 'orange' | 'full' | 'closed'
        phase: lifecycle.phase, // 'upcoming' | 'active' | 'expired'
        isActiveVisit: lifecycle.isActiveVisit,
        isExpired: lifecycle.isExpired,
        isBookingClosed: lifecycle.isOnlineBookingClosed,
        isCounterClosed: counterClosed,
        civilDate: lifecycle.civilDateStr,
        isMidnightSpillover: lifecycle.isMidnightSpillover,
        busynessVal,
        busynessColor, // 'green' | 'yellow' | 'red'
        isClosed: onlineClosed
      };
    });

    // Preserve visibility into confirmed bookings from prior normal <-> festival transitions
    const preservedLegacySlots = existingDocs
      .filter(doc => !activeSlotIds.has(doc.slotId || doc.slotCode) && ((doc.bookedCount || 0) > 0 || (doc.counterBookedCount || 0) > 0))
      .map(doc => ({
        slotId: doc.slotId || doc.slotCode,
        label: doc.label || doc.slotId || doc.slotCode,
        bookedCount: doc.bookedCount || 0,
        counterBookedCount: doc.counterBookedCount || 0,
        capacity: doc.capacity
      }));

    return res.json({
      date,
      isFestival,
      crowdImpact: meta?.crowdImpact || null,
      hasExtendedHours,
      configuredCapacity: customCapacity || (hasExtendedHours ? 784 : 370),
      festivalName: isFestival ? (namesByDate[date] || 'Mandir Parv / Festival') : null,
      slots,
      preservedLegacySlots
    });
  } catch (err) {
    console.error('[getDateSlots] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getMonthCalendar,
  getDateSlots
};
