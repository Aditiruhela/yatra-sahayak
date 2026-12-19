/**
 * crowdEngine.js — Deterministic Mathura Darshan Crowd Prediction Engine.
 *
 * Signals incorporated:
 *  1. Day-of-week pattern (weekend & Friday lift vs mid-week baseline)
 *  2. Verified Mathura festival tiering & proximity:
 *       - 'major':      5.0x on day, +/-3d decay (2.5x, 1.8x, 1.4x)
 *       - 'moderate':   1.85x on day, +/-1d mild decay (1.2x)
 *       - 'observance': 1.18x on day, no multi-day surge spillover
 *  3. Mathura weather forecast (live/cached within 5-day IST window; neutral 1.0x beyond)
 *  4. Real slot booking occupancy when slots exist for the date
 *  5. Historical same-weekday gate check-in turnout when sufficient sample data exists
 *
 * IMPORTANT: All numbers returned are model estimates (`isEstimate: true`), never live gate counts.
 */

const weatherIntegration = require('../integrations/weather');

// DAY_MULTIPLIERS (JS Sunday=0 ... Saturday=6)
const DAY_MULTIPLIERS = { 0: 1.18, 1: 1.00, 2: 0.96, 3: 0.98, 4: 1.00, 5: 1.04, 6: 1.24 };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const HOURLY_BUSYNESS = {
  0: [10, 20, 34, 47, 59, 67, 72, 71, 66, 61, 68, 76, 84, 88, 86, 71],
  1: [8, 17, 27, 40, 51, 57, 61, 58, 54, 58, 66, 76, 84, 88, 87, 80],
  2: [8, 18, 28, 38, 47, 53, 55, 53, 48, 51, 60, 70, 79, 83, 84, 80],
  3: [10, 18, 28, 40, 48, 55, 57, 54, 50, 50, 60, 72, 82, 88, 87, 80],
  4: [8, 18, 27, 39, 47, 54, 58, 55, 52, 56, 65, 74, 82, 88, 87, 81],
  5: [5, 15, 25, 37, 44, 50, 53, 50, 47, 51, 65, 77, 84, 86, 84, 77],
  6: [5, 15, 28, 43, 57, 68, 74, 71, 64, 60, 64, 79, 91, 100, 96, 85]
};

async function fetchWeatherForecast() {
  const res = await weatherIntegration.fetch();
  return res.data || null;
}

function getWeatherMultiplier(dateStr, forecastData) {
  return weatherIntegration.getWeatherMultiplier(dateStr, forecastData);
}

function getDayOfWeekUtc(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

/**
 * Resolve tier-aware festival impact & proximity without automatically treating every
 * Panchang date or Ekadashi as a major red temple crowd event.
 */
function getFestivalProximity(dateStr, festivalDates = [], festivalDetailsByDate = null) {
  if (!Array.isArray(festivalDates) || festivalDates.length === 0) {
    return {
      multiplier: 1.0,
      minDaysAway: Infinity,
      nearestFestivalDate: null,
      isFestival: false,
      crowdImpact: null,
      influencingImpact: null
    };
  }

  const getImpact = (d) => {
    const meta = festivalDetailsByDate && festivalDetailsByDate[d];
    return meta?.crowdImpact || 'major';
  };

  if (festivalDates.includes(dateStr)) {
    const impact = getImpact(dateStr);
    const sameDayMult = impact === 'major' ? 5.0 : (impact === 'moderate' ? 1.85 : 1.18);
    return {
      multiplier: sameDayMult,
      minDaysAway: 0,
      nearestFestivalDate: dateStr,
      isFestival: true,
      crowdImpact: impact,
      influencingImpact: impact
    };
  }

  const targetMs = Date.parse(`${dateStr}T12:00:00Z`);
  let bestMultiplier = 1.0;
  let bestDaysAway = Infinity;
  let bestFestivalDate = null;
  let bestImpact = null;

  for (const fest of festivalDates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fest)) continue;
    const fMs = Date.parse(`${fest}T12:00:00Z`);
    const diffDays = Math.round(Math.abs(targetMs - fMs) / (1000 * 60 * 60 * 24));
    const impact = getImpact(fest);

    let mult = 1.0;
    if (impact === 'major') {
      if (diffDays === 1) mult = 2.5;
      else if (diffDays === 2) mult = 1.8;
      else if (diffDays === 3) mult = 1.4;
    } else if (impact === 'moderate') {
      if (diffDays === 1) mult = 1.2;
    }
    // 'observance' events carry 1.0x proximity multiplier (no multi-day rush spillover)

    if (mult > bestMultiplier || (mult === bestMultiplier && diffDays < bestDaysAway)) {
      bestMultiplier = mult;
      bestDaysAway = diffDays;
      bestFestivalDate = fest;
      bestImpact = impact;
    }
  }

  return {
    multiplier: bestMultiplier,
    minDaysAway: bestDaysAway,
    nearestFestivalDate: bestFestivalDate,
    isFestival: false,
    crowdImpact: null,
    influencingImpact: bestImpact
  };
}

function festivalMultiplier(dateStr, festivalDates = [], festivalDetailsByDate = null) {
  return getFestivalProximity(dateStr, festivalDates, festivalDetailsByDate).multiplier;
}

function computeOccupancyMultiplier(bookedSeats = 0, totalCapacity = 0) {
  if (!totalCapacity || totalCapacity <= 0 || !bookedSeats || bookedSeats <= 0) {
    return { multiplier: 1.0, occupancyPct: 0 };
  }
  const ratio = Math.min(1, bookedSeats / totalCapacity);
  const occupancyPct = Math.round(ratio * 100);
  if (ratio >= 0.85) return { multiplier: 1.40, occupancyPct };
  if (ratio >= 0.50) return { multiplier: 1.22, occupancyPct };
  if (ratio >= 0.25) return { multiplier: 1.10, occupancyPct };
  return { multiplier: 1.0, occupancyPct };
}

function computeHistoricalCheckinFactor(dow, historicalByDow = null) {
  const entry = historicalByDow && historicalByDow[dow];
  if (!entry || entry.sampleDays < 3 || entry.avgCheckedIn < 20) {
    return { multiplier: 1.0, used: false, sampleDays: entry?.sampleDays || 0 };
  }

  const ratio = entry.avgCheckedIn / Math.max(1, entry.overallAvgCheckedIn || entry.avgCheckedIn);
  const clamped = Math.max(0.85, Math.min(1.25, Number(ratio.toFixed(2))));
  return { multiplier: clamped, used: Math.abs(clamped - 1.0) >= 0.02, sampleDays: entry.sampleDays };
}

function predictCrowdDetails(dateStr, festivalDates = [], options = {}) {
  const {
    weatherMult = 1.0,
    weatherAssessment = null,
    baseNormal = 50000,
    bookedSeats = 0,
    totalCapacity = 0,
    historicalByDow = null,
    festivalNamesByDate = {},
    festivalDetailsByDate = null,
    festivalDataAvailable = true
  } = options;

  const dow = getDayOfWeekUtc(dateStr);
  const dayName = DAY_NAMES[dow];
  const dayMult = DAY_MULTIPLIERS[dow] || 1.0;

  const festProx = getFestivalProximity(dateStr, festivalDates, festivalDetailsByDate);
  const festMult = festProx.multiplier;
  const effectiveWeatherMult = weatherAssessment ? weatherAssessment.multiplier : (weatherMult || 1.0);
  const occupancy = computeOccupancyMultiplier(bookedSeats, totalCapacity);
  const historical = computeHistoricalCheckinFactor(dow, historicalByDow);

  const expectedCrowd = Math.round(
    baseNormal * dayMult * festMult * effectiveWeatherMult * occupancy.multiplier * historical.multiplier
  );
  const level = crowdToColor(expectedCrowd, baseNormal);

  const reasons = [];
  if (festProx.isFestival) {
    const fName = festivalNamesByDate[dateStr] || festivalDetailsByDate?.[dateStr]?.name || 'Temple Festival';
    const tierTag = festProx.crowdImpact ? `, ${festProx.crowdImpact}` : '';
    reasons.push(`${fName} (${festMult}x${tierTag})`);
  } else if (festProx.multiplier > 1.0 && festProx.minDaysAway <= 3 && festProx.nearestFestivalDate) {
    const fName = festivalNamesByDate[festProx.nearestFestivalDate] || festivalDetailsByDate?.[festProx.nearestFestivalDate]?.name || 'Festival';
    reasons.push(`Within ${festProx.minDaysAway}d of ${fName} (${festMult}x)`);
  } else {
    const isWeekend = dow === 0 || dow === 6;
    reasons.push(`${isWeekend ? 'Weekend' : 'Weekday'} (${dayName}, ${dayMult}x)`);
  }

  if (occupancy.occupancyPct >= 25) {
    reasons.push(`${occupancy.occupancyPct}% slots booked (${occupancy.multiplier}x)`);
  }
  if (historical.used) {
    reasons.push(`historical gate trend (${historical.multiplier}x)`);
  }
  if (weatherAssessment) {
    reasons.push(weatherAssessment.reason);
  } else if (effectiveWeatherMult !== 1.0) {
    reasons.push(`weather factor ${effectiveWeatherMult}x`);
  }
  if (!festivalDataAvailable) {
    reasons.push('festival calendar incomplete for this year');
  }

  let dataStatus = 'estimated';
  if (!festivalDataAvailable) {
    dataStatus = 'incomplete';
  } else if (weatherAssessment?.source === 'live') {
    dataStatus = 'live';
  } else if (weatherAssessment?.source === 'cache') {
    dataStatus = 'cached';
  }

  const festMeta = festivalDetailsByDate?.[dateStr] || null;
  const festivalName = festProx.isFestival
    ? (festivalNamesByDate[dateStr] || festMeta?.name || 'Mandir Parv / Festival')
    : null;

  return {
    expectedCrowd,
    isEstimate: true,
    estimateLabel: 'Model Estimate (not live gate census)',
    level,
    dayOfWeek: dow,
    dayName,
    isFestival: festProx.isFestival,
    crowdImpact: festProx.crowdImpact,
    hasExtendedHours: Boolean(festMeta?.extendedHours),
    slotCapacity: festMeta?.slotCapacity || null,
    festivalName,
    occupancyPct: occupancy.occupancyPct,
    weatherMultiplier: effectiveWeatherMult,
    weatherSource: weatherAssessment?.source || 'neutral_estimate',
    dataStatus,
    multipliers: {
      day: dayMult,
      festival: festMult,
      weather: effectiveWeatherMult,
      occupancy: occupancy.multiplier,
      historical: historical.multiplier
    },
    reason: `Estimated: ${reasons.join(' · ')}`
  };
}

function predictCrowdLevel(dateStr, festivalDates = [], weatherMult = 1.0, baseNormal = 50000) {
  return predictCrowdDetails(dateStr, festivalDates, { weatherMult, baseNormal }).expectedCrowd;
}

function crowdToColor(expectedCrowd, normalBaseline = 50000) {
  const ratio = expectedCrowd / normalBaseline;
  if (ratio < 1.3) return 'green';
  if (ratio < 2.5) return 'yellow';
  return 'red';
}

function getHourlyBusyness(dow, hour) {
  const d = HOURLY_BUSYNESS[dow] || HOURLY_BUSYNESS[1];
  if (hour >= 6 && hour <= 21) {
    return d[hour - 6] || 50;
  }
  if (hour === 5) {
    return Math.round((d[0] || 10) * 0.5);
  }
  const nightDecay = { 22: 0.6, 23: 0.4, 0: 0.3, 1: 0.2 };
  return Math.round((d[15] || 70) * (nightDecay[hour] || 0.5));
}

function busynessToColor(val) {
  if (val < 40) return 'green';
  if (val < 70) return 'yellow';
  return 'red';
}

module.exports = {
  DAY_MULTIPLIERS,
  HOURLY_BUSYNESS,
  fetchWeatherForecast,
  getWeatherMultiplier,
  getFestivalProximity,
  festivalMultiplier,
  computeOccupancyMultiplier,
  computeHistoricalCheckinFactor,
  predictCrowdDetails,
  predictCrowdLevel,
  crowdToColor,
  getHourlyBusyness,
  busynessToColor
};
