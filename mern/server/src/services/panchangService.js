const Config = require('../models/Config');
const { invalidateFestivalCache } = require('./slotsEngine');

const LAT = 27.4924;
const LON = 77.6737;

// Default standard baseline temple festival dates for Mathura (in case fresh sync is offline)
const BASELINE_FESTIVALS = [
  "2026-03-03", // Holi
  "2026-03-04", // Dhulandi
  "2026-03-27", // Ram Navami
  "2026-08-16", // Janmashtami
  "2026-08-17", // Nandotsav
  "2026-09-04", // Radhashtami
  "2026-10-20", // Dussehra
  "2026-11-08", // Diwali
  "2026-11-09", // Govardhan Puja
  "2026-11-10"  // Bhai Dooj
];

async function syncFestivals({ apiKey, year, mockResponse } = {}) {
  const currentYear = year || new Date().getFullYear();
  const rawKey = (apiKey || process.env.FESTIVAL_API_KEY || '').trim();
  const key = (!rawKey || rawKey.toLowerCase().startsWith('your_') || rawKey.toLowerCase().startsWith('paste_')) ? '' : rawKey;

  // Read existing valid dates in DB so we preserve them on failure
  const existingConfig = await Config.findOne({ key: 'festivals' });
  const existingDates = existingConfig?.value?.dates || BASELINE_FESTIVALS;

  let festivals = [];

  if (mockResponse) {
    festivals = mockResponse.festivals || [];
  } else {
    if (!key) {
      console.warn('[panchangService] FESTIVAL_API_KEY missing, preserving existing valid dates.');
      return {
        success: false,
        error: 'API key not configured',
        dates: existingDates,
        preservedPrevious: true
      };
    }

    try {
      const url = `https://shubh.live/api/v1/panchang/festivals?lat=${LAT}&lon=${LON}&year=${currentYear}`;
      const res = await fetch(url, {
        headers: { 'X-API-Key': key },
        signal: AbortSignal.timeout(10000)
      });

      if (!res.ok) {
        throw new Error(`Panchang API returned HTTP ${res.status}`);
      }

      const data = await res.json();
      festivals = data.festivals || [];
    } catch (err) {
      console.warn(`[panchangService] Failed to sync with live provider: ${err.message}. Preserving previous valid dates.`);
      return {
        success: false,
        error: err.message,
        dates: existingDates,
        preservedPrevious: true
      };
    }
  }

  // Validate dates: must match YYYY-MM-DD
  const validDates = [];
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

  for (const item of festivals) {
    const d = item.date || (typeof item === 'string' ? item : null);
    if (d && dateRegex.test(d)) {
      validDates.push(d);
    }
  }

  const uniqueSortedDates = Array.from(new Set(validDates)).sort();

  if (!uniqueSortedDates.length) {
    console.warn('[panchangService] Provider returned zero valid dates. Keeping previously stored dates.');
    return {
      success: false,
      error: 'No valid dates in provider response',
      dates: existingDates,
      preservedPrevious: true
    };
  }

  // Store in MongoDB
  await Config.findOneAndUpdate(
    { key: 'festivals' },
    {
      key: 'festivals',
      value: {
        year: currentYear,
        dates: uniqueSortedDates
      },
      updatedAt: new Date(),
      source: mockResponse ? 'Controlled Mock / Test' : 'ShubhAI Panchang API'
    },
    { upsert: true, new: true }
  );

  invalidateFestivalCache();

  return {
    success: true,
    year: currentYear,
    count: uniqueSortedDates.length,
    dates: uniqueSortedDates,
    preservedPrevious: false
  };
}

module.exports = {
  syncFestivals,
  BASELINE_FESTIVALS
};

