/**
 * mathuraPanchangEngine.js — Offline Astronomical Hindu Panchang & Braj Festival Engine.
 *
 * Library:
 *   @ishubhamx/panchangam-js (MIT) backed by astronomy-engine (MIT, VSOP87/DE405 ephemeris).
 *
 * Geography & Calendar Convention:
 *   - Location: Shri Krishna Janmabhoomi / Mathura, Uttar Pradesh (27.4924° N, 77.6737° E, 174m)
 *   - Timezone: Asia/Kolkata (UTC+05:30)
 *   - Lunar system: North Indian Purnimanta (Chaitra = 0 .. Phalguna = 11) + Lahiri Chitrapaksha ayanamsa
 *   - Tradition: Vaishnava / Braj observances (Saptami-free Udaya Ashtami for Mathura Janmashtami,
 *     Arunodaya-pure Ekadashi, Pradosh/Udaya rules for Holika Dahan, Diwali & Dhanteras,
 *     Adhik Maas handling suppressing regular festivals and keeping Padmini/Parama Ekadashis)
 *
 * Uncertainty Flagging:
 *   - Never fabricates dates outside the validated calculation horizon (2026-2035).
 *   - Automatically flags dates for Admin review (`needsReview: true`) when Bhadra overlaps
 *     ritual windows or when a decisive Tithi boundary falls close to Sunrise / Sunset / Nisitha.
 */

const panchangam = require('@ishubhamx/panchangam-js');
const Astronomy = require('astronomy-engine');

const MATHURA_LAT = 27.4924;
const MATHURA_LON = 77.6737;
const MATHURA_ELEVATION_M = 174;
const IST_OFFSET_MIN = 330; // Asia/Kolkata +05:30
const IST_OFFSET_MS = IST_OFFSET_MIN * 60 * 1000;

const MIN_CALC_YEAR = 2026;
const MAX_CALC_YEAR = 2035;

const BOUNDARY_UNCERTAINTY_MIN = 40; // Flag boundary within +/- 40 min of decisive solar event
const IMPACT_RANK = { observance: 1, moderate: 2, major: 3 };

const MATHURA_OBSERVER = new panchangam.Observer(
  MATHURA_LAT,
  MATHURA_LON,
  MATHURA_ELEVATION_M
);

const yearCalculationCache = new Map();

function isYearSupportedOffline(year) {
  const y = Number(year);
  return Number.isInteger(y) && y >= MIN_CALC_YEAR && y <= MAX_CALC_YEAR;
}

function addDaysIso(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function toIstDateStr(date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
}

function isVishtiKaranaAt(time) {
  const sunTrop = Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Sun, time, true)).elon;
  const moonTrop = Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Moon, time, true)).elon;
  let diff = (moonTrop - sunTrop) % 360;
  if (diff < 0) diff += 360;
  const karanaSlot = Math.floor(diff / 6) + 1; // 1..60
  return karanaSlot <= 56 && karanaSlot % 7 === 0;
}

function tithiDiffNear(momentMs, targetTithi, windowMinutes = BOUNDARY_UNCERTAINTY_MIN) {
  const deltaMs = windowMinutes * 60 * 1000;
  const before = panchangam.getTithiAtTime(new Date(momentMs - deltaMs));
  const at = panchangam.getTithiAtTime(new Date(momentMs));
  const after = panchangam.getTithiAtTime(new Date(momentMs + deltaMs));
  return before !== at || at !== after || before === targetTithi && after !== targetTithi;
}

function mergeSameDateItems(existing, incoming) {
  if (!existing) {
    const baseNames = Array.isArray(incoming.festivalNames) && incoming.festivalNames.length > 0
      ? incoming.festivalNames
      : [incoming.name];
    return {
      ...incoming,
      festivalNames: Array.from(new Set(baseNames.filter(Boolean)))
    };
  }

  const combinedNames = Array.from(
    new Set([
      ...(existing.festivalNames || [existing.name]),
      ...(incoming.festivalNames || [incoming.name])
    ].filter(Boolean))
  );

  const highestImpact =
    (IMPACT_RANK[incoming.crowdImpact] || 1) >= (IMPACT_RANK[existing.crowdImpact] || 1)
      ? incoming.crowdImpact
      : existing.crowdImpact;

  const caps = [existing.slotCapacity, incoming.slotCapacity].filter(v => Number.isFinite(Number(v)) && Number(v) > 0);
  const slotCapacity = caps.length > 0 ? Math.max(...caps.map(Number)) : null;

  const sugCaps = [existing.suggestedSlotCapacity, incoming.suggestedSlotCapacity].filter(v => Number.isFinite(Number(v)) && Number(v) > 0);
  const suggestedSlotCapacity = sugCaps.length > 0 ? Math.max(...sugCaps.map(Number)) : null;

  const reviewReasons = [existing.reviewReason, incoming.reviewReason].filter(Boolean);

  return {
    date: existing.date,
    name: combinedNames.join(' / '),
    festivalNames: combinedNames,
    crowdImpact: highestImpact,
    extendedHours: Boolean(existing.extendedHours || incoming.extendedHours),
    slotCapacity,
    suggestedExtendedHours: Boolean(existing.suggestedExtendedHours || incoming.suggestedExtendedHours),
    suggestedSlotCapacity,
    source: existing.source,
    needsReview: Boolean(existing.needsReview || incoming.needsReview),
    reviewReason: reviewReasons.length > 0 ? Array.from(new Set(reviewReasons)).join('; ') : null,
    calculationNote: existing.calculationNote || incoming.calculationNote || null
  };
}

function computeMakarSankrantiDate(year) {
  const probe = new Date(Date.UTC(year, 0, 10, 0, 0, 0));
  const aya = panchangam.getAyanamsa(probe);
  const sankranti = panchangam.findNextSankranti(probe, aya);
  if (!sankranti || sankranti.rashi !== 9) return null;

  const exact = sankranti.exactTime;
  const civilIst = toIstDateStr(exact);
  const sunrise = panchangam.getSunrise(new Date(`${civilIst}T00:00:00+05:30`), MATHURA_OBSERVER, { timezoneOffset: IST_OFFSET_MIN });
  const sunset = panchangam.getSunset(new Date(`${civilIst}T00:00:00+05:30`), MATHURA_OBSERVER, { timezoneOffset: IST_OFFSET_MIN });

  // After local sunset -> Makar Sankranti Punya Kala moves to following sunrise
  if (sunset && exact.getTime() > sunset.getTime()) {
    return addDaysIso(civilIst, 1);
  }
  // Between midnight and sunrise -> Punya Kala falls on same morning civil date
  if (sunrise && exact.getTime() <= sunrise.getTime()) {
    return civilIst;
  }
  return civilIst;
}

const inflightAsyncCalcByYear = new Map();

function unsupportedYearResult(targetYear) {
  return {
    supported: false,
    year: targetYear,
    festivals: [],
    dates: [],
    adhikMonths: [],
    reviewCount: 0,
    source: 'unavailable',
    engine: '@ishubhamx/panchangam-js (MIT) + astronomy-engine (MIT)',
    coordinates: { lat: MATHURA_LAT, lon: MATHURA_LON, elevationM: MATHURA_ELEVATION_M, timezone: 'Asia/Kolkata' }
  };
}

function computeDayRow(cur) {
  const dayStart = new Date(`${cur}T00:00:00+05:30`);
  const sunrise = panchangam.getSunrise(dayStart, MATHURA_OBSERVER, { timezoneOffset: IST_OFFSET_MIN }) ||
    new Date(`${cur}T06:15:00+05:30`);
  const sunset = panchangam.getSunset(dayStart, MATHURA_OBSERVER, { timezoneOffset: IST_OFFSET_MIN }) ||
    new Date(`${cur}T18:00:00+05:30`);

  const srMs = sunrise.getTime();
  const ssMs = sunset.getTime();
  const dayLenMs = Math.max(10 * 3600000, ssMs - srMs);

  const arunodaya = new Date(srMs - 96 * 60 * 1000);
  const purvahna = new Date(srMs + dayLenMs * 0.35);
  const madhyahna = new Date(srMs + dayLenMs * 0.50);
  const aparahna = new Date(srMs + dayLenMs * 0.70);
  const pradoshLate = new Date(ssMs + 90 * 60 * 1000);

  const aya = panchangam.getAyanamsa(sunrise);
  const sunSid = panchangam.getPlanetaryPosition(Astronomy.Body.Sun, sunrise, aya).longitude;
  const moonSid = panchangam.getPlanetaryPosition(Astronomy.Body.Moon, sunrise, aya).longitude;
  const masa = panchangam.getMasa(sunSid, moonSid, sunrise, 'purnimanta');

  return {
    dateStr: cur,
    sunrise,
    sunset,
    srMs,
    ssMs,
    masaIndex: masa.index, // 0=Chaitra .. 11=Phalguna
    masaName: masa.name,
    isAdhika: Boolean(masa.isAdhika),
    tSr: panchangam.getTithiAtTime(sunrise),
    tArun: panchangam.getTithiAtTime(arunodaya),
    tPurv: panchangam.getTithiAtTime(purvahna),
    tMadh: panchangam.getTithiAtTime(madhyahna),
    tApar: panchangam.getTithiAtTime(aparahna),
    tSs: panchangam.getTithiAtTime(sunset),
    tPradL: panchangam.getTithiAtTime(pradoshLate),
    bhadraAtApar: isVishtiKaranaAt(aparahna),
    bhadraAtSs: isVishtiKaranaAt(sunset)
  };
}

function finalizeRowsMidnight(rows) {
  for (let i = 0; i < rows.length - 1; i++) {
    const cur = rows[i];
    const next = rows[i + 1];
    const midnight = new Date((cur.ssMs + next.srMs) / 2);
    cur.midnightMs = midnight.getTime();
    cur.tNisitha = panchangam.getTithiAtTime(midnight);
    const ayaMid = panchangam.getAyanamsa(midnight);
    const moonMidTrop = Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Moon, midnight, true)).elon;
    const moonMidSid = (moonMidTrop - ayaMid + 360) % 360;
    cur.nakNisitha = panchangam.getNakshatra(moonMidSid);
  }
  return rows;
}

/**
 * Compute daily Mathura Panchang snapshot for `year` (with +/- 1 day padding for Dec<->Jan & Nisitha).
 */
function buildYearAstronomyTable(year) {
  const startIso = addDaysIso(`${year}-01-01`, -1);
  const endIso = addDaysIso(`${year}-12-31`, 1);
  const rows = [];
  for (let cur = startIso; cur <= endIso; cur = addDaysIso(cur, 1)) {
    rows.push(computeDayRow(cur));
  }
  return finalizeRowsMidnight(rows);
}

/**
 * Non-blocking chunked astronomy table builder yielding every 30 days to keep event-loop latency low.
 */
async function buildYearAstronomyTableAsync(year, yieldEveryDays = 30) {
  const startIso = addDaysIso(`${year}-01-01`, -1);
  const endIso = addDaysIso(`${year}-12-31`, 1);
  const rows = [];
  let count = 0;
  for (let cur = startIso; cur <= endIso; cur = addDaysIso(cur, 1)) {
    rows.push(computeDayRow(cur));
    count++;
    if (count % yieldEveryDays === 0) {
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  return finalizeRowsMidnight(rows);
}

/**
 * Extract festivals from computed Panchang rows for `targetYear`.
 */
function extractFestivalsFromRows(rows, targetYear) {
  const byDate = new Map();
  const adhikMonthSet = new Set();

  const pushFest = (dateStr, name, opts = {}) => {
    if (!dateStr || !dateStr.startsWith(`${targetYear}-`)) return;
    // Calculated / unverified dates keep standard operational schedule until verified or Admin-approved.
    // Advisory schedule hints live strictly in suggestedExtendedHours / suggestedSlotCapacity.
    const item = {
      date: dateStr,
      name,
      festivalNames: Array.isArray(opts.festivalNames) && opts.festivalNames.length > 0 ? opts.festivalNames : [name],
      crowdImpact: opts.crowdImpact || 'observance',
      extendedHours: false,
      slotCapacity: null,
      suggestedExtendedHours: Boolean(opts.extendedHours),
      suggestedSlotCapacity: opts.slotCapacity !== undefined ? opts.slotCapacity : null,
      source: 'calculated',
      needsReview: Boolean(opts.needsReview),
      reviewReason: opts.reviewReason || null,
      calculationNote: opts.calculationNote || 'Mathura IST VSOP87 / Purnimanta Drik Panchang calculation'
    };
    byDate.set(dateStr, mergeSameDateItems(byDate.get(dateStr), item));
  };

  // 1. Makar Sankranti (Solar Sidereal Capricorn Ingress)
  const sankrantiDate = computeMakarSankrantiDate(targetYear);
  if (sankrantiDate) {
    pushFest(sankrantiDate, 'Makar Sankranti', { crowdImpact: 'major', extendedHours: false, slotCapacity: 550 });
  }

  let holikaDate = null;
  let diwaliDate = null;
  let janmashtamiVaishnavaDate = null;
  let janmashtamiSmartaDate = null;
  let devutthanaDate = null;

  for (let i = 1; i < rows.length - 1; i++) {
    const cur = rows[i];
    const prev = rows[i - 1];
    const next = rows[i + 1];
    if (!cur.dateStr.startsWith(`${targetYear}-`)) continue;

    if (cur.isAdhika) {
      adhikMonthSet.add(`Adhik ${cur.masaName}`);
      // Adhik Maas observes Padmini (Shukla 11) and Parama (Krishna 26) Ekadashis only
      const isSecondEkadashiDay = (t) =>
        cur.tSr === t && (cur.tArun === t || next.tSr !== t) &&
        !(prev.isAdhika && prev.tSr === t && prev.tArun === t);

      if (cur.tSr === 11 && prev.tSr !== 11 && cur.tArun === 11) {
        pushFest(cur.dateStr, 'Padmini Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      } else if (cur.tSr === 11 && prev.tSr === 11) {
        pushFest(cur.dateStr, 'Padmini Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      } else if (isSecondEkadashiDay(12) && prev.tSr === 10) {
        pushFest(cur.dateStr, 'Padmini Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      }

      if (cur.tSr === 26 && prev.tSr !== 26 && cur.tArun === 26) {
        pushFest(cur.dateStr, 'Parama Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      } else if (cur.tSr === 26 && prev.tSr === 26) {
        pushFest(cur.dateStr, 'Parama Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      } else if (isSecondEkadashiDay(27) && prev.tSr === 25) {
        pushFest(cur.dateStr, 'Parama Ekadashi (Adhik Maas)', { crowdImpact: 'moderate' });
      }
      continue;
    }

    const mIdx = cur.masaIndex;
    const paksha = cur.tSr <= 15 ? 'Shukla' : 'Krishna';

    // 2. Routine & Special Vaishnava Ekadashis (Dashami-viddha-verjana at Arunodaya)
    if (cur.tSr === 11 || cur.tSr === 26) {
      const target = cur.tSr;
      const pureAtArunodaya = cur.tArun === target;
      const repeatedToday = prev && !prev.isAdhika && prev.tSr === target;
      const nextAlsoSame = next && !next.isAdhika && next.tSr === target;

      // Vaishnava fast takes second sunrise if Dashami touches Arunodaya and next day holds Ekadashi/Dwadashi
      const useToday = pureAtArunodaya || repeatedToday || !nextAlsoSame;
      if (useToday && !(repeatedToday && prev.tArun === target)) {
        const isDevutthana = mIdx === 7 && target === 11;
        const isNirjala = mIdx === 2 && target === 11;
        const isMokshada = mIdx === 8 && target === 11;
        const isDevshayani = mIdx === 3 && target === 11;

        if (isDevutthana) {
          devutthanaDate = cur.dateStr;
          pushFest(cur.dateStr, 'Devutthana / Prabodhini Ekadashi (Mathura)', {
            crowdImpact: 'major',
            extendedHours: true,
            slotCapacity: 784
          });
        } else if (isNirjala) {
          pushFest(cur.dateStr, 'Nirjala Ekadashi', {
            crowdImpact: 'major',
            extendedHours: false,
            slotCapacity: 550
          });
        } else if (isMokshada) {
          pushFest(cur.dateStr, 'Mokshada Ekadashi & Gita Jayanti', {
            festivalNames: ['Mokshada Ekadashi', 'Gita Jayanti'],
            crowdImpact: 'major',
            extendedHours: false,
            slotCapacity: 550
          });
        } else if (isDevshayani) {
          pushFest(cur.dateStr, 'Devshayani Ekadashi', { crowdImpact: 'moderate' });
        } else {
          const ekMasaIdx = paksha === 'Krishna' ? (mIdx + 11) % 12 : mIdx;
          const ekName = panchangam.getEkadashiName(ekMasaIdx, paksha, false) || `${cur.masaName} Ekadashi`;
          pushFest(cur.dateStr, `${ekName} (Vaishnava)`, { crowdImpact: 'observance' });
        }
      }
    }

    // 3. Magha (masa 10): Vasant Panchami & Magha Purnima
    if (mIdx === 10) {
      if ((cur.tSr === 5 || cur.tPurv === 5) && !(prev.masaIndex === 10 && (prev.tSr === 5 || prev.tPurv === 5))) {
        pushFest(cur.dateStr, 'Vasant Panchami', { crowdImpact: 'moderate' });
      }
      if (cur.tSr === 15) {
        pushFest(cur.dateStr, 'Magha Purnima', { crowdImpact: 'moderate' });
      }
    }

    // 4. Phalguna (masa 11): Maha Shivaratri (Nisitha 29) & Holika Dahan (Pradosh 15)
    if (mIdx === 11) {
      if (cur.tNisitha === 29) {
        const edge = tithiDiffNear(cur.midnightMs, 29);
        pushFest(cur.dateStr, 'Maha Shivaratri', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784,
          needsReview: edge,
          reviewReason: edge ? 'Chaturdashi transition occurs near Mathura midnight (Nisitha Kala)' : null
        });
      }
      if (cur.tSs === 15 || (cur.tPradL === 15 && next.tSs !== 15)) {
        const hadBhadra = cur.bhadraAtSs || cur.bhadraAtApar;
        holikaDate = cur.dateStr;
        pushFest(cur.dateStr, 'Holika Dahan', {
          crowdImpact: 'major',
          extendedHours: false,
          slotCapacity: 550,
          needsReview: hadBhadra,
          reviewReason: hadBhadra ? 'Bhadra (Vishti Karana) active during daytime/Pradosh — verify muhurat sunset offset' : null
        });
      }
    }

    // 5. Chaitra (masa 0): Navratri, Ram Navami, Hanuman Jayanti
    if (mIdx === 0) {
      if (cur.tSr === 1 && !prev.isAdhika) {
        pushFest(cur.dateStr, 'Chaitra Navratri Ghatasthapana', { crowdImpact: 'moderate' });
      }
      if (cur.tSr === 8) {
        pushFest(cur.dateStr, 'Chaitra Durga Ashtami', { crowdImpact: 'moderate' });
      }
      if (cur.tMadh === 9 || (cur.tSr === 9 && prev.tMadh !== 9 && next.tSr !== 9)) {
        const edge = cur.tMadh !== 9 || cur.tSr !== 9;
        pushFest(cur.dateStr, 'Ram Navami', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784,
          needsReview: edge,
          reviewReason: edge ? 'Navami spans boundary around sunrise/Madhyahna — verify temple calendar' : null
        });
      }
      if (cur.tSr === 15) {
        pushFest(cur.dateStr, 'Hanuman Jayanti / Chaitra Purnima', { crowdImpact: 'moderate' });
      }
    }

    // 6. Vaishakha (masa 1): Akshaya Tritiya, Narasimha Jayanti, Vaishakha Purnima
    if (mIdx === 1) {
      if (cur.tSr === 3) {
        pushFest(cur.dateStr, 'Akshaya Tritiya', { crowdImpact: 'major', extendedHours: false, slotCapacity: 550 });
      }
      if (cur.tSr === 14) {
        pushFest(cur.dateStr, 'Narasimha Jayanti', { crowdImpact: 'observance' });
      }
      if (cur.tSr === 15) {
        pushFest(cur.dateStr, 'Vaishakha Purnima / Buddha Purnima', { crowdImpact: 'moderate' });
      }
    }

    // 7. Jyeshtha (masa 2): Ganga Dussehra
    if (mIdx === 2 && cur.tSr === 10) {
      pushFest(cur.dateStr, 'Ganga Dussehra', { crowdImpact: 'moderate' });
    }

    // 8. Ashadha (masa 3): Guru Purnima
    if (mIdx === 3 && cur.tSr === 15) {
      pushFest(cur.dateStr, 'Guru Purnima', { crowdImpact: 'major', extendedHours: false, slotCapacity: 550 });
    }

    // 9. Shravana (masa 4): Hariyali Teej, Nag Panchami, Raksha Bandhan
    if (mIdx === 4) {
      if (cur.tSr === 3) {
        pushFest(cur.dateStr, 'Hariyali Teej (Braj)', { crowdImpact: 'major', extendedHours: false, slotCapacity: 550 });
      }
      if (cur.tSr === 5) {
        pushFest(cur.dateStr, 'Nag Panchami', { crowdImpact: 'observance' });
      }
      if (cur.tSr === 15) {
        const prevApar15 = prev.masaIndex === 4 && prev.tApar === 15 && !prev.bhadraAtApar;
        const edge = prevApar15 || cur.bhadraAtApar;
        pushFest(cur.dateStr, 'Raksha Bandhan / Shravana Purnima', {
          crowdImpact: 'major',
          extendedHours: false,
          slotCapacity: 550,
          needsReview: edge,
          reviewReason: prevApar15
            ? 'Purnima covered prior Aparahna while prevailing at sunrise — verify Shravana Purnima alignment'
            : (cur.bhadraAtApar ? 'Bhadra active during Aparahna — check post-Bhadra timing' : null)
        });
      }
    }

    // 10. Bhadrapada (masa 5): Shri Krishna Janmashtami (Mathura Vaishnava Udaya 23), Radhashtami (8), Ganesh Chaturthi (4)
    if (mIdx === 5) {
      // Check Smarta night-Ashtami when Saptami prevailed at sunrise
      if (cur.tSr === 22 && cur.tNisitha === 23 && next.tSr === 23) {
        janmashtamiSmartaDate = cur.dateStr;
        pushFest(cur.dateStr, 'Smarta Janmashtami', { crowdImpact: 'moderate' });
      }
      if (cur.tSr === 23) {
        janmashtamiVaishnavaDate = cur.dateStr;
        pushFest(cur.dateStr, 'Shri Krishna Janmashtami (Mathura / Vaishnava)', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784
        });
      }
      if (cur.tSr === 4) {
        pushFest(cur.dateStr, 'Ganesh Chaturthi', { crowdImpact: 'observance' });
      }
      if (cur.tSr === 8) {
        pushFest(cur.dateStr, 'Radhashtami (Braj)', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784
        });
      }
    }

    // 11. Ashwina (masa 6): Sharad Navratri, Durga Ashtami, Dussehra, Sharad Purnima
    if (mIdx === 6) {
      if (cur.tSr === 1 && !(prev.masaIndex === 6 && prev.tSr === 1)) {
        pushFest(cur.dateStr, 'Sharad Navratri Ghatasthapana', { crowdImpact: 'moderate' });
      }
      if (cur.tSr === 8 && !(prev.masaIndex === 6 && prev.tSr === 8)) {
        pushFest(cur.dateStr, 'Durga Ashtami', { crowdImpact: 'moderate' });
      }
      if (cur.tApar === 10 && !(prev.masaIndex === 6 && prev.tApar === 10)) {
        pushFest(cur.dateStr, 'Dussehra / Vijayadashami', { crowdImpact: 'major', extendedHours: false, slotCapacity: 550 });
      }
      if (cur.tNisitha === 15) {
        const edge = cur.tSr !== 15;
        pushFest(cur.dateStr, 'Sharad Purnima (Braj)', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784,
          needsReview: edge,
          reviewReason: edge ? 'Kojagara/Purnima at midnight differs from Udaya Tithi sunrise — verify Sharad Purnima night vs day' : null
        });
      } else if (cur.tSr === 15 && prev.tNisitha !== 15) {
        pushFest(cur.dateStr, 'Sharad Purnima (Braj)', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784
        });
      }
    }

    // 12. Kartika (masa 7): Karwa Chauth, Dhanteras, Diwali, Govardhan Puja, Bhai Dooj, Chhath, Tulsi Vivah, Dev Deepawali
    if (mIdx === 7) {
      if (cur.tSr === 19 && cur.tNisitha === 19) {
        pushFest(cur.dateStr, 'Karwa Chauth', { crowdImpact: 'observance' });
      }
      // Dhanteras: Trayodashi (28) in evening Pradosh, or fallback Udaya 28 if neither day hits sunset/Pradosh
      const hasTrayodashiPradosh = cur.tSs === 28 || (cur.tPradL === 28 && next.tSs !== 28);
      const isUdayaTrayodashiNoPradosh =
        cur.tSr === 28 &&
        cur.tSs !== 28 &&
        prev.tSs !== 28 &&
        prev.tPradL !== 28 &&
        next.tSs !== 28;
      if (hasTrayodashiPradosh || isUdayaTrayodashiNoPradosh) {
        const edge = isUdayaTrayodashiNoPradosh || tithiDiffNear(cur.ssMs, 28);
        pushFest(cur.dateStr, 'Dhanteras', {
          crowdImpact: 'moderate',
          needsReview: edge,
          reviewReason: edge ? 'Trayodashi transition falls near Mathura sunset (Pradosh Kala)' : null
        });
      }
      if (cur.tSs === 30 || (cur.tPradL === 30 && next.tSs !== 30)) {
        diwaliDate = cur.dateStr;
        const edge = tithiDiffNear(cur.ssMs, 30);
        pushFest(cur.dateStr, 'Diwali / Deepawali', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784,
          needsReview: edge,
          reviewReason: edge ? 'Amavasya transition occurs near Pradosh sunset boundary' : null
        });
      }
      // Bhai Dooj (Yam Dwitiya): Kartika Shukla Dwitiya prevailing during Aparahna
      if (cur.tApar === 2 && !(prev.masaIndex === 7 && prev.tApar === 2)) {
        pushFest(cur.dateStr, 'Bhai Dooj / Yam Dwitiya (Mathura)', { crowdImpact: 'moderate' });
      } else if (cur.tSr === 2 && cur.tApar !== 2 && prev.tApar !== 2 && next.tSr !== 2) {
        pushFest(cur.dateStr, 'Bhai Dooj / Yam Dwitiya (Mathura)', { crowdImpact: 'moderate' });
      }
      if (cur.tSr === 6) {
        pushFest(cur.dateStr, 'Chhath Puja', { crowdImpact: 'observance' });
      }
      if (cur.tSr === 15) {
        pushFest(cur.dateStr, 'Dev Deepawali / Kartik Purnima', {
          crowdImpact: 'major',
          extendedHours: true,
          slotCapacity: 784
        });
      }
    }
  }

  // Post-pass linked celebrations derived deterministically from exact anchor instants:
  // Holi Dhulandi (day following Holika Dahan)
  if (holikaDate) {
    const holiDate = addDaysIso(holikaDate, 1);
    pushFest(holiDate, 'Holi / Dhulandi (Braj)', {
      crowdImpact: 'major',
      extendedHours: true,
      slotCapacity: 784
    });
  }

  // Nandotsav in Mathura immediately follows Vaishnava Janmashtami when separated from Smarta
  if (janmashtamiVaishnavaDate && janmashtamiSmartaDate && janmashtamiVaishnavaDate !== janmashtamiSmartaDate) {
    pushFest(addDaysIso(janmashtamiVaishnavaDate, 1), 'Nandotsav', {
      crowdImpact: 'major',
      extendedHours: false,
      slotCapacity: 550
    });
  }

  // Govardhan Puja / Annakut (first daytime Shukla Pratipada after Diwali)
  if (diwaliDate) {
    const dPlus1 = addDaysIso(diwaliDate, 1);
    const dPlus2 = addDaysIso(diwaliDate, 2);
    const r1 = rows.find(r => r.dateStr === dPlus1);
    const r2 = rows.find(r => r.dateStr === dPlus2);
    let govDate = dPlus1;
    if (r1 && r2 && r1.tSr === 30 && r1.tMadh === 30 && r1.tApar === 30 && r2.tSr === 1) {
      govDate = dPlus2; // Amavasya prevailed across dPlus1 daytime (e.g. 2026 -> Nov 10)
    }
    pushFest(govDate, 'Govardhan Puja / Annakut (Braj)', {
      crowdImpact: 'major',
      extendedHours: true,
      slotCapacity: 784
    });
  }

  // Tulsi Vivah follows Devutthana Ekadashi on Dwadashi
  if (devutthanaDate) {
    pushFest(addDaysIso(devutthanaDate, 1), 'Tulsi Vivah', { crowdImpact: 'moderate' });
  }

  const festivals = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const reviewCount = festivals.filter(f => f.needsReview).length;

  const result = {
    supported: true,
    year: targetYear,
    festivals,
    dates: festivals.map(f => f.date),
    adhikMonths: Array.from(adhikMonthSet),
    reviewCount,
    source: 'calculated',
    engine: '@ishubhamx/panchangam-js (MIT) + astronomy-engine (MIT)',
    coordinates: { lat: MATHURA_LAT, lon: MATHURA_LON, elevationM: MATHURA_ELEVATION_M, timezone: 'Asia/Kolkata' }
  };

  yearCalculationCache.set(targetYear, result);
  return result;
}

function calculateFestivalsForYear(year) {
  const targetYear = Number(year);
  if (!isYearSupportedOffline(targetYear)) return unsupportedYearResult(targetYear);
  if (yearCalculationCache.has(targetYear)) return yearCalculationCache.get(targetYear);
  const rows = buildYearAstronomyTable(targetYear);
  return extractFestivalsFromRows(rows, targetYear);
}

async function calculateFestivalsForYearAsync(year) {
  const targetYear = Number(year);
  if (!isYearSupportedOffline(targetYear)) return unsupportedYearResult(targetYear);
  if (yearCalculationCache.has(targetYear)) return yearCalculationCache.get(targetYear);
  if (inflightAsyncCalcByYear.has(targetYear)) return inflightAsyncCalcByYear.get(targetYear);

  const p = (async () => {
    const rows = await buildYearAstronomyTableAsync(targetYear, 30);
    return extractFestivalsFromRows(rows, targetYear);
  })();
  inflightAsyncCalcByYear.set(targetYear, p);
  try {
    return await p;
  } finally {
    inflightAsyncCalcByYear.delete(targetYear);
  }
}

module.exports = {
  MATHURA_LAT,
  MATHURA_LON,
  MATHURA_ELEVATION_M,
  MIN_CALC_YEAR,
  MAX_CALC_YEAR,
  isYearSupportedOffline,
  calculateFestivalsForYear,
  calculateFestivalsForYearAsync,
  mergeSameDateItems
};
