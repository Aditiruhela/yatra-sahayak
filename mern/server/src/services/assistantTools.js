/**
 * assistantTools.js — Real Grounded Tools for Yatra Sahayak AI Assistant.
 *
 * Rules:
 * 1. Zero invention of operational data.
 * 2. Deterministic calculations from project models.
 * 3. Scoped access control for user data.
 */

const Slot = require('../models/Slot');
const Family = require('../models/Family');
const {
  getSlotDefinitions,
  getFestivalDetailsMap,
  getKolkataTime,
  evaluateSlotLifecycle,
  isDateFullyPast,
  fmtHour
} = require('./slotsEngine');
const {
  predictCrowdDetails,
  crowdToColor,
  DAY_MULTIPLIERS,
  HOURLY_BUSYNESS,
  festivalMultiplier
} = require('./crowdEngine');
const { resolveEffectiveSlotLimits } = require('../controllers/bookingController');
const weatherIntegration = require('../integrations/weather');
const { KNOWN_FESTIVALS_2026, isValidYMD, addDaysToKolkata } = require('../utils/dateParser');

// Invert known festivals for date-to-name lookup
const DATE_TO_FESTIVAL_NAME = {};
for (const [name, d] of Object.entries(KNOWN_FESTIVALS_2026)) {
  if (!DATE_TO_FESTIVAL_NAME[d]) {
    DATE_TO_FESTIVAL_NAME[d] = name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
}

function matchesTimePreference(slot, timeOfDay) {
  if (!timeOfDay) return true;
  const hour = slot.hour != null ? slot.hour : parseInt((slot.startTime || '12').split(':')[0], 10);
  if (timeOfDay === 'morning') return hour >= 5 && hour < 12;
  if (timeOfDay === 'afternoon') return hour >= 12 && hour < 15;
  if (timeOfDay === 'evening') return hour >= 15 && hour <= 20;
  if (timeOfDay === 'night') return hour > 20 || hour < 5;
  return true;
}

/**
 * 1. get_weather({ date })
 */
async function getWeatherTool({ date }) {
  const { todayStr } = getKolkataTime();
  const targetDate = date || todayStr;
  if (!isValidYMD(targetDate)) {
    return { date: targetDate, isForecastAvailable: false, isInvalidDate: true, error: 'Invalid calendar date.' };
  }

  try {
    const weatherRes = await weatherIntegration.fetch();
    const forecastData = weatherRes.data;

    if (!forecastData || !Array.isArray(forecastData.list)) {
      return {
        date: targetDate,
        isForecastAvailable: false,
        message: 'Live weather forecast is currently unavailable for Mathura; neutral factor (1.0) is applied.'
      };
    }

    const dayRows = weatherIntegration.getForecastRowsForKolkataDate(forecastData, targetDate);

    if (dayRows.length === 0) {
      return {
        date: targetDate,
        isForecastAvailable: false,
        message: 'This date is beyond the 5-day live OpenWeather forecast window. Check closer to your visit date (3-5 days ahead).'
      };
    }

    const temps = dayRows.map(r => r.main?.temp).filter(t => t !== undefined);
    const feels = dayRows.map(r => r.main?.feels_like).filter(t => t !== undefined);
    const pops = dayRows.map(r => r.pop || 0);
    const humidities = dayRows.map(r => r.main?.humidity).filter(h => h !== undefined);
    const conditions = dayRows.map(r => r.weather?.[0]?.description || '').filter(Boolean);

    const avgTemp = temps.reduce((a, b) => a + b, 0) / (temps.length || 1);
    const avgFeels = feels.reduce((a, b) => a + b, 0) / (feels.length || 1);
    const maxPop = Math.max(...pops, 0);
    const avgHumidity = humidities.reduce((a, b) => a + b, 0) / (humidities.length || 1);

    return {
      date: targetDate,
      isForecastAvailable: true,
      temp: Number(avgTemp.toFixed(1)),
      feelsLike: Number(avgFeels.toFixed(1)),
      tempMin: Math.min(...temps),
      tempMax: Math.max(...temps),
      rainProbability: Math.round(maxPop * 100),
      weatherCondition: conditions[0] || 'Clear',
      humidity: Math.round(avgHumidity),
      dataFreshness: weatherRes.cachedAt || new Date().toISOString()
    };
  } catch (err) {
    return {
      date: targetDate,
      isForecastAvailable: false,
      error: err.message
    };
  }
}

/**
 * 2. get_festival_info({ date })
 */
async function getFestivalInfoTool({ date } = {}) {
  const { todayStr } = getKolkataTime();
  const targetDate = date || todayStr;
  if (!isValidYMD(targetDate)) {
    return { date: targetDate, isInvalidDate: true, error: 'Invalid calendar date.' };
  }

  const festivalsIntegration = require('../integrations/festivals');
  const y = Number(targetDate.slice(0, 4));
  await festivalsIntegration.ensureFestivalsForYears([y, y + 1]);
  const { getFestivalDetailsMap: getFestMap } = require('./slotsEngine');
  const { dates: festivalDates, extendedDates, namesByDate, detailsByDate } = await getFestMap();
  const isFestival = festivalDates.includes(targetDate);
  const hasExtendedHours = extendedDates.includes(targetDate);
  const festName = namesByDate[targetDate] || DATE_TO_FESTIVAL_NAME[targetDate] || (isFestival ? 'Vishesh Mandir Parv' : null);

  const upcomingDates = Array.from(new Set(festivalDates))
    .filter(d => isValidYMD(d) && d >= todayStr)
    .sort((a, b) => a.localeCompare(b));

  const upcomingFestivals = upcomingDates.slice(0, 8).map(d => ({
    date: d,
    name: namesByDate[d] || DATE_TO_FESTIVAL_NAME[d] || 'Temple Festival / Parv',
    crowdImpact: detailsByDate[d]?.crowdImpact || 'observance',
    extendedHours: Boolean(detailsByDate[d]?.extendedHours)
  }));

  const targetTime = new Date(targetDate + 'T00:00:00').getTime();
  let nearestDate = null;
  let minDaysAway = Infinity;

  for (const f of festivalDates) {
    if (!isValidYMD(f)) continue;
    const fTime = new Date(f + 'T00:00:00').getTime();
    const diff = Math.round(Math.abs(targetTime - fTime) / (1000 * 60 * 60 * 24));
    if (diff < minDaysAway) {
      minDaysAway = diff;
      nearestDate = f;
    }
  }

  const mult = festivalMultiplier(targetDate, festivalDates, detailsByDate);

  return {
    date: targetDate,
    isFestival,
    hasExtendedHours,
    crowdImpact: detailsByDate[targetDate]?.crowdImpact || null,
    festivalName: festName,
    nextFestival: upcomingFestivals[0] || null,
    upcomingFestivals,
    nearestFestivalDate: nearestDate,
    nearestFestivalName: nearestDate ? (namesByDate[nearestDate] || DATE_TO_FESTIVAL_NAME[nearestDate] || 'Tyohar/Parv') : null,
    proximityDays: minDaysAway === Infinity ? null : minDaysAway,
    applicableMultiplier: mult,
    scheduleNote: hasExtendedHours
      ? 'Special extended festival schedule: Mandir darshan runs 7:00 AM to 2:00 AM (19 slots).'
      : (isFestival
        ? 'Festival calendar date (normal seasonal darshan hours unless extended hours configured).'
        : 'Normal daily darshan schedule.')
  };
}

/**
 * 3. get_slot_status({ date, visitorCount, timeOfDay, specificHour })
 */
async function getSlotStatusTool({ date, visitorCount = 1, timeOfDay = null, specificHour = null } = {}) {
  const kolkata = getKolkataTime();
  const targetDate = date || kolkata.todayStr;

  if (!isValidYMD(targetDate)) {
    return {
      date: targetDate,
      isInvalidDate: true,
      error: `Invalid calendar date "${targetDate}".`
    };
  }

  const requestedGroup = Math.max(1, parseInt(visitorCount, 10) || 1);
  const festivalsIntegration = require('../integrations/festivals');
  await festivalsIntegration.ensureFestivalsForYears([Number(targetDate.slice(0, 4))]);
  const { dates: festivalDates, extendedDates, detailsByDate } = await getFestivalDetailsMap();
  const isFestival = festivalDates.includes(targetDate);
  const hasExtendedHours = extendedDates.includes(targetDate);
  const customCapacity = detailsByDate[targetDate]?.slotCapacity || null;
  const slotDefs = getSlotDefinitions(targetDate, hasExtendedHours, customCapacity);

  const slotDocs = await Slot.find({ date: targetDate });
  const docMap = {};
  for (const doc of slotDocs) {
    docMap[doc.slotCode || doc.slotId] = doc;
  }

  const isPastDate = isDateFullyPast(targetDate, hasExtendedHours, kolkata);
  let totalRemainingSeats = 0;
  let availableSlotsCount = 0;

  const slotDetails = slotDefs.map(def => {
    const doc = docMap[def.slotCode];
    const booked = doc ? doc.bookedCount : 0;
    const { effectiveCapacity, effectiveOnlineLimit } = resolveEffectiveSlotLimits(def, doc);
    const lifecycle = evaluateSlotLifecycle(targetDate, def, kolkata);
    const isPast = isPastDate || lifecycle.isExpired;
    const isBookingClosed = isPastDate || lifecycle.isOnlineBookingClosed;
    const available = isBookingClosed ? 0 : Math.max(0, effectiveOnlineLimit - booked);
    const fitsGroup = !isBookingClosed && available >= requestedGroup;
    const isFull = !isBookingClosed && available === 0;

    if (available > 0) {
      totalRemainingSeats += available;
      availableSlotsCount++;
    }

    return {
      slotCode: def.slotCode,
      label: def.label,
      hour: def.hour,
      startTime: def.startTime || (def.hour != null ? `${String(def.hour).padStart(2, '0')}:00` : null),
      endTime: def.endTime || (def.hour != null ? `${String((def.hour + 1) % 24).padStart(2, '0')}:00` : null),
      capacity: effectiveCapacity,
      onlineLimit: effectiveOnlineLimit,
      bookedCount: booked,
      seatsRemaining: available,
      fitsGroup,
      isFull,
      isPast,
      isActiveVisit: lifecycle.isActiveVisit,
      isBookingClosed,
      phase: lifecycle.phase,
      civilDate: lifecycle.civilDateStr,
      status: isBookingClosed ? (lifecycle.isActiveVisit ? 'active' : 'closed') : (isFull ? 'full' : 'available')
    };
  });

  const matchingSlots = slotDetails.filter(s => {
    if (!s.fitsGroup) return false;
    if (specificHour !== null && specificHour !== undefined) return s.hour === specificHour;
    return matchesTimePreference(s, timeOfDay);
  });

  // If no slot matches all constraints (e.g. evening full or >group capacity), provide real alternatives
  let nearestAlternatives = [];
  if (matchingSlots.length === 0 && !isPastDate) {
    nearestAlternatives = slotDetails
      .filter(s => s.fitsGroup)
      .slice(0, 3)
      .map(s => ({ date: targetDate, label: s.label, seatsRemaining: s.seatsRemaining }));

    // If whole day has no fitting slot, check tomorrow
    if (nearestAlternatives.length === 0) {
      const nextDate = addDaysToKolkata(targetDate, 1);
      const nextExtended = extendedDates.includes(nextDate);
      const nextCap = detailsByDate[nextDate]?.slotCapacity || null;
      const nextDefs = getSlotDefinitions(nextDate, nextExtended, nextCap);
      const nextDocs = await Slot.find({ date: nextDate });
      const nextDocMap = {};
      for (const doc of nextDocs) nextDocMap[doc.slotCode || doc.slotId] = doc;

      nearestAlternatives = nextDefs
        .map(d => {
          const doc = nextDocMap[d.slotCode];
          const { effectiveOnlineLimit } = resolveEffectiveSlotLimits(d, doc);
          const avail = Math.max(0, effectiveOnlineLimit - (doc ? doc.bookedCount : 0));
          return { date: nextDate, label: d.label, hour: d.hour, seatsRemaining: avail };
        })
        .filter(s => s.seatsRemaining >= requestedGroup && matchesTimePreference(s, timeOfDay))
        .slice(0, 3)
        .map(({ date: dStr, label, seatsRemaining }) => ({ date: dStr, label, seatsRemaining }));
    }
  }

  return {
    date: targetDate,
    isFestival,
    hasExtendedHours,
    visitorCount: requestedGroup,
    timeOfDay: timeOfDay || null,
    totalSlots: slotDefs.length,
    availableSlotsCount,
    totalRemainingSeats,
    suitableSlotsCount: matchingSlots.length,
    suitableSlots: matchingSlots,
    nearestAlternatives,
    slots: slotDetails
  };
}

/**
 * 4. get_crowd_prediction({ date })
 */
async function getCrowdPredictionTool({ date }) {
  const { todayStr } = getKolkataTime();
  const targetDate = date || todayStr;
  if (!isValidYMD(targetDate)) {
    return { date: targetDate, isInvalidDate: true, error: 'Invalid calendar date.' };
  }

  const festivalsIntegration = require('../integrations/festivals');
  await festivalsIntegration.ensureFestivalsForYears([Number(targetDate.slice(0, 4))]);
  const { dates: festivalDates, namesByDate, detailsByDate } = await getFestivalDetailsMap();
  const weatherRes = await weatherIntegration.fetch();
  const weatherAssessment = weatherIntegration.getWeatherAssessment(targetDate, weatherRes.data, weatherRes);

  const prediction = predictCrowdDetails(targetDate, festivalDates, {
    weatherAssessment,
    festivalNamesByDate: namesByDate,
    festivalDetailsByDate: detailsByDate,
    festivalDataAvailable: festivalDates.some(d => d.startsWith(`${targetDate.slice(0, 4)}-`))
  });

  const dow = prediction.dayOfWeek;
  const expected = prediction.expectedCrowd;
  const color = crowdToColor(expected);

  let category = 'shanti';
  let displayLevel = 'Low';
  if (expected > 125000) {
    category = 'bhaari';
    displayLevel = 'Very High';
  } else if (expected >= 95000) {
    category = 'bhaari';
    displayLevel = 'High';
  } else if (expected >= 65000) {
    category = 'madhyam';
    displayLevel = 'Moderate';
  }

  const hourlyCurve = HOURLY_BUSYNESS[dow] || [];
  const quietHours = [];
  const peakHours = [];
  const startHour = 5;
  hourlyCurve.forEach((val, idx) => {
    const h = startHour + idx;
    const label = `${fmtHour(h)} - ${fmtHour(h + 1)}`;
    if (val <= 45) quietHours.push({ hour: label, index: val });
    if (val >= 80) peakHours.push({ hour: label, index: val });
  });

  return {
    date: targetDate,
    baseNormal: 50000,
    dayOfWeek: dow,
    dayName: prediction.dayName,
    dayMultiplier: DAY_MULTIPLIERS[dow] || 1.0,
    festivalMultiplier: prediction.multipliers.festival,
    weatherMultiplier: prediction.weatherMultiplier,
    expectedCrowd: expected,
    isEstimate: true,
    estimateLabel: prediction.estimateLabel,
    dataStatus: prediction.dataStatus,
    reason: prediction.reason,
    crowdCategory: category,
    displayLevel,
    trafficLevel: color || category,
    trafficColor: color,
    crowdLevel: color || category,
    hourlyBusynessCurve: hourlyCurve,
    recommendedComfortableHours: quietHours.slice(0, 3).map(q => q.hour),
    peakRushHours: peakHours.slice(0, 3).map(p => p.hour)
  };
}

/**
 * 5. get_temple_timings({ date })
 */
async function getTempleTimingsTool({ date }) {
  const { todayStr } = getKolkataTime();
  const targetDate = date || todayStr;
  if (!isValidYMD(targetDate)) {
    return { date: targetDate, isInvalidDate: true, error: 'Invalid calendar date.' };
  }

  const festivalsIntegration = require('../integrations/festivals');
  await festivalsIntegration.ensureFestivalsForYears([Number(targetDate.slice(0, 4))]);
  const { dates: festivalDates, extendedDates } = await getFestivalDetailsMap();
  const isFestival = festivalDates.includes(targetDate);
  const hasExtendedHours = extendedDates.includes(targetDate);
  const month = parseInt(targetDate.split('-')[1], 10);
  const isSummer = (month >= 4 && month <= 9);

  const morningDarshan = '05:30 AM – 12:00 PM';
  const eveningDarshan = hasExtendedHours
    ? '07:00 AM – 02:00 AM (Extended Festival Darshan)'
    : (isSummer ? '04:00 PM – 09:30 PM (Summer Schedule)' : '03:00 PM – 08:30 PM (Winter Schedule)');

  return {
    temple: 'Shri Krishna Janmabhoomi, Mathura Dham',
    date: targetDate,
    isFestival,
    hasExtendedHours,
    morningDarshan,
    eveningDarshan,
    darshanSchedule: {
      morning: morningDarshan,
      evening: eveningDarshan,
      summerEvening: '04:00 PM – 09:30 PM (Apr - Sep)',
      winterEvening: '03:00 PM – 08:30 PM (Oct - Mar)'
    },
    aartis: [
      { name: 'Mangala Aarti', time: '05:30 AM' },
      { name: 'Shringar Aarti', time: '08:00 AM' },
      { name: 'Rajbhog Aarti', time: '11:45 AM' },
      { name: 'Sandhya Aarti', time: '06:30 PM' },
      { name: 'Shayan Aarti', time: isSummer ? '09:15 PM' : '08:15 PM' }
    ],
    guidelines: {
      reportingTime: 'Arrive at the entry gate 15-20 minutes before your booked slot.',
      entryGate: 'Gate No. 1 (Main Entrance) & Gate No. 3',
      documents: 'Carry your Digital QR Pass and valid government photo ID.',
      restrictedItems: 'Mobile phones, cameras, electronics, and leather belts/wallets are not allowed inside the sanctum.',
      facilities: 'Complimentary cloakroom/lockers, shoe counters, and senior citizen wheelchair assistance are available at Gate 1 & Gate 3.'
    }
  };
}

/**
 * 6. get_family_booking({ familyCode, requestingUser })
 */
async function getFamilyBookingTool(args, userContext = null) {
  const familyCode = (typeof args === 'string') ? args : args?.familyCode;
  const requestingUser = userContext || args?.requestingUser || null;

  if (!familyCode) return { error: 'Family code zaroori hai.' };
  const cleanCode = familyCode.toUpperCase().trim();

  if (!requestingUser) {
    return {
      error: 'Suraksha kaaranon se, apni booking dekhne ke liye kripya pehle sign in karein ya apna 6-akshar ka Family Code verified account se use karein.'
    };
  }

  if (requestingUser.role === 'pilgrim' || requestingUser.role === 'visitor') {
    const userCode = (requestingUser.familyCode || '').toUpperCase().trim();
    if (userCode && userCode !== cleanCode) {
      console.warn(`[assistant tool] Pilgrim ${requestingUser.phone || requestingUser.id} blocked from viewing family ${cleanCode} (Forbidden)`);
      return {
        error: 'Forbidden: Devotees can only access their own family bookings.'
      };
    }
  }

  const family = await Family.findOne({ familyCode: cleanCode });
  if (!family) {
    return { error: `Family code "${cleanCode}" nahi mila.` };
  }

  if (requestingUser.role === 'pilgrim' || requestingUser.role === 'visitor') {
    const userCode = (requestingUser.familyCode || '').toUpperCase().trim();
    const ownsFamily = (userCode && userCode === cleanCode) ||
                       (requestingUser.phone && family.leadPhone === requestingUser.phone) ||
                       (requestingUser.id && String(family.userId) === String(requestingUser.id));

    if (!ownsFamily) {
      console.warn(`[assistant tool] Pilgrim ${requestingUser.phone || requestingUser.id} blocked from viewing family ${cleanCode} (Forbidden)`);
      return {
        error: 'Forbidden: Devotees can only access their own family bookings.'
      };
    }
  }

  return {
    familyCode: family.familyCode,
    familyName: family.familyName,
    membersCount: (family.members || []).length,
    bookings: (family.bookings || []).map(b => ({
      bookingId: b.bookingId,
      visitDate: b.visitDate,
      slotId: b.slotId,
      status: b.status,
      checkStatus: b.checkStatus || 'Not Checked In',
      bookedAt: b.bookedAt
    }))
  };
}

// ── Gemini Function Declarations Schema ──────────────────────────────────────

const GEMINI_FUNCTION_DECLARATIONS = [
  {
    name: 'get_weather',
    description: 'Fetch live Mathura weather forecast for a date (YYYY-MM-DD): temperature, rain probability, condition, humidity.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date in YYYY-MM-DD format (Asia/Kolkata).' }
      },
      required: ['date']
    }
  },
  {
    name: 'get_festival_info',
    description: 'Query temple festival calendar for a date (YYYY-MM-DD) AND retrieve sorted upcoming festivals with their dates and names.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date in YYYY-MM-DD format.' }
      },
      required: ['date']
    }
  },
  {
    name: 'get_slot_status',
    description: 'Fetch live darshan slots availability from MongoDB for a date (YYYY-MM-DD). Supports optional visitorCount (1-15) and timeOfDay (morning/afternoon/evening/night) to return suitableSlots matching capacity.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date in YYYY-MM-DD format.' },
        visitorCount: { type: 'INTEGER', description: 'Total visitors needing seats together in one slot (e.g. 5).' },
        timeOfDay: { type: 'STRING', description: 'Optional preference: morning, afternoon, evening, or night.' }
      },
      required: ['date']
    }
  },
  {
    name: 'get_crowd_prediction',
    description: 'Calculate deterministic crowd estimate for a date (YYYY-MM-DD), returning expectedCrowd, displayLevel (Low/Moderate/High/Very High), recommendedComfortableHours, and peakRushHours.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date in YYYY-MM-DD format.' }
      },
      required: ['date']
    }
  },
  {
    name: 'get_temple_timings',
    description: 'Get authoritative temple darshan opening/closing hours, seasonal summer/winter timings, Aarti schedule, and gate rules for a date (YYYY-MM-DD).',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date in YYYY-MM-DD format.' }
      },
      required: ['date']
    }
  },
  {
    name: 'get_family_booking',
    description: 'Look up authenticated devotee family booking pass details by 6-character Family Code.',
    parameters: {
      type: 'OBJECT',
      properties: {
        familyCode: { type: 'STRING', description: '6-character uppercase Family Code.' }
      },
      required: ['familyCode']
    }
  }
];

module.exports = {
  getWeatherTool,
  getFestivalInfoTool,
  getSlotStatusTool,
  getCrowdPredictionTool,
  getTempleTimingsTool,
  getFamilyBookingTool,
  GEMINI_FUNCTION_DECLARATIONS
};
