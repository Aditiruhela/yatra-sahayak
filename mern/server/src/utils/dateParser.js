/**
 * dateParser.js — Asia/Kolkata Natural Date, Visitor Count, Time & Context Resolver.
 *
 * Centralizes deterministic interpretation for English, Hindi, and casual Hinglish queries
 * so both LLM prompting and fallback synthesis operate over consistent verified parameters.
 */

const { getKolkataTime } = require('../services/slotsEngine');

const KNOWN_FESTIVALS_2026 = {
  'janmashtami': '2026-09-04',
  'krishna janmashtami': '2026-09-04',
  'radhashtami': '2026-09-19',
  'radha ashtami': '2026-09-19',
  'holi': '2026-03-04',
  'holika dahan': '2026-03-03',
  'diwali': '2026-11-08',
  'deepawali': '2026-11-08',
  'govardhan puja': '2026-11-10',
  'dev deepawali': '2026-11-24',
  'makar sankranti': '2026-01-14',
  'sankranti': '2026-01-14',
  'shivratri': '2026-02-15',
  'maha shivratri': '2026-02-15',
  'ram navami': '2026-03-26',
  'hanuman jayanti': '2026-04-02',
  'guru purnima': '2026-07-29',
  'raksha bandhan': '2026-08-28',
  'sharad purnima': '2026-10-25',
  'gita jayanti': '2026-12-20',
  'mokshada ekadashi': '2026-12-20'
};

const DAY_NAMES = {
  'sunday': 0, 'itwaar': 0, 'itwar': 0, 'ravivaar': 0, 'raviwar': 0, 'ravivar': 0, 'etwar': 0,
  'monday': 1, 'somvaar': 1, 'somwar': 1, 'somvar': 1,
  'tuesday': 2, 'mangalvaar': 2, 'mangalwar': 2, 'mangalvar': 2,
  'wednesday': 3, 'budhvaar': 3, 'budhwar': 3, 'budhvar': 3,
  'thursday': 4, 'guruvaar': 4, 'guruwar': 4, 'guruvar': 4, 'veervaar': 4, 'veervar': 4, 'brihaspativaar': 4, 'brihaspativar': 4,
  'friday': 5, 'shukravaar': 5, 'shukrawar': 5, 'shukravar': 5,
  'saturday': 6, 'shanivaar': 6, 'shaniwar': 6, 'shanivar': 6
};

const MONTH_NAMES = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function isValidYMD(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function addDaysToKolkata(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getNextWeekday(referenceDateStr, targetDow, forceNextWeek = false) {
  const [y, m, d] = referenceDateStr.split('-').map(Number);
  const curr = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const currDow = curr.getUTCDay();
  let diff = targetDow - currDow;
  if (diff <= 0) diff += 7;
  if (forceNextWeek && diff < 7) diff += 7;
  return addDaysToKolkata(referenceDateStr, diff);
}

function getUpcomingWeekendDates(referenceDateStr, currentHour = 12, nextWeekend = false) {
  const [y, m, d] = referenceDateStr.split('-').map(Number);
  const curr = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const currDow = curr.getUTCDay();
  let daysToSat = (6 - currDow + 7) % 7;
  if (daysToSat === 0 && currentHour >= 20) daysToSat = 7;
  if (nextWeekend) daysToSat += 7;
  return [addDaysToKolkata(referenceDateStr, daysToSat), addDaysToKolkata(referenceDateStr, daysToSat + 1)];
}

/**
 * Extracts all dates mentioned in a single text string relative to referenceDateStr.
 * Returns { dates: string[], invalidDates: string[] }.
 */
function resolveDatesInText(text, referenceDateStr, currentHour = 12) {
  if (!text || typeof text !== 'string') return { dates: [], invalidDates: [] };
  const lower = text.toLowerCase();
  const resolved = [];
  const invalidDates = [];

  const pushUnique = (dateStr) => {
    if (!dateStr) return;
    if (!isValidYMD(dateStr)) {
      if (!invalidDates.includes(dateStr)) invalidDates.push(dateStr);
      return;
    }
    if (!resolved.includes(dateStr)) resolved.push(dateStr);
  };

  // 1. Explicit ISO YYYY-MM-DD
  const isoMatches = lower.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
  isoMatches.forEach(pushUnique);

  // 2. Numeric DD/MM/YYYY or DD-MM-YYYY
  const dmyMatches = [...lower.matchAll(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/g)];
  for (const m of dmyMatches) {
    const dd = String(m[1]).padStart(2, '0');
    const mm = String(m[2]).padStart(2, '0');
    const yyyy = m[3];
    pushUnique(`${yyyy}-${mm}-${dd}`);
  }

  // 3. Natural month expressions ("5 December", "5th Dec", "Dec 5", "5 Dec 2026")
  const monthKeysPattern = Object.keys(MONTH_NAMES).join('|');
  const dayFirstRx = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthKeysPattern})(?:\\s+(\\d{4}))?\\b`, 'gi');
  const monthFirstRx = new RegExp(`\\b(${monthKeysPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'gi');

  const refYear = parseInt(referenceDateStr.slice(0, 4), 10);
  for (const match of lower.matchAll(dayFirstRx)) {
    const dayNum = parseInt(match[1], 10);
    const monthNum = MONTH_NAMES[match[2].toLowerCase()];
    const yearNum = match[3] ? parseInt(match[3], 10) : refYear;
    let candidate = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    if (!match[3] && isValidYMD(candidate) && candidate < referenceDateStr) {
      candidate = `${yearNum + 1}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
    pushUnique(candidate);
  }
  for (const match of lower.matchAll(monthFirstRx)) {
    const monthNum = MONTH_NAMES[match[1].toLowerCase()];
    const dayNum = parseInt(match[2], 10);
    const yearNum = match[3] ? parseInt(match[3], 10) : refYear;
    let candidate = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    if (!match[3] && isValidYMD(candidate) && candidate < referenceDateStr) {
      candidate = `${yearNum + 1}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
    pushUnique(candidate);
  }

  // 4. "next month 15th" / "agle mahine 15"
  const nextMonthMatch = lower.match(/(?:next\s+month\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+next\s+month|agle\s+mahine\s+(\d{1,2}))/i);
  if (nextMonthMatch) {
    const dayNum = parseInt(nextMonthMatch[1] || nextMonthMatch[2] || nextMonthMatch[3], 10);
    const [refY, refM] = referenceDateStr.split('-').map(Number);
    const nextM = refM === 12 ? 1 : refM + 1;
    const nextY = refM === 12 ? refY + 1 : refY;
    pushUnique(`${nextY}-${String(nextM).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`);
  }

  // 5. Known festivals by name
  for (const [festName, festDate] of Object.entries(KNOWN_FESTIVALS_2026)) {
    if (lower.includes(festName)) pushUnique(festDate);
  }

  // 6. Relative day words (English, Hinglish, Hindi casual spelling)
  if (/\b(parso|parson|prso|day\s+after\s+tomorrow)\b/.test(lower) || lower.includes('परसों')) {
    pushUnique(addDaysToKolkata(referenceDateStr, 2));
  }
  if (/\b(kal|kl|kll|tomorrow|tmrw|2morrow)\b/.test(lower) || lower.includes('कल')) {
    pushUnique(addDaysToKolkata(referenceDateStr, 1));
  }
  if (/\b(aaj|aj|aajj|today|tonight|this\s+evening|this\s+morning)\b/.test(lower) || lower.includes('आज')) {
    pushUnique(referenceDateStr);
  }

  // 7. Weekend references
  if (/\bnext\s+weekend\b/.test(lower)) {
    getUpcomingWeekendDates(referenceDateStr, currentHour, true).forEach(pushUnique);
  } else if (/\bweekend\b/.test(lower)) {
    getUpcomingWeekendDates(referenceDateStr, currentHour, false).forEach(pushUnique);
  }

  // 8. Weekday references ("this Sunday", "next Monday", "ravivar", etc.)
  for (const [dayName, dow] of Object.entries(DAY_NAMES)) {
    const nextDayRx = new RegExp(`\\bnext\\s+${dayName}\\b`, 'i');
    const plainDayRx = new RegExp(`\\b${dayName}\\b`, 'i');
    if (nextDayRx.test(lower)) {
      pushUnique(getNextWeekday(referenceDateStr, dow, true));
    } else if (plainDayRx.test(lower)) {
      pushUnique(getNextWeekday(referenceDateStr, dow, false));
    }
  }

  return { dates: resolved, invalidDates };
}

function resolveDateFromText(text, referenceDateStr) {
  const baseDate = referenceDateStr || getKolkataTime().todayStr;
  const { dates } = resolveDatesInText(text, baseDate);
  return dates.length > 0 ? dates[0] : null;
}

function extractGroupSize(text) {
  if (!text || typeof text !== 'string') return null;
  const lower = text.toLowerCase();

  // Number before count word: "5 log", "5 logo", "5 logon", "4 people", "3 लोगों"
  const suffixMatch = lower.match(
    /\b(\d{1,2})\s*(?:logon|logo|log|vyaktiyon|vyakti|members|member|people|person|persons|pilgrims|yatris|yatri|seats|seat|adults|tickets)\b/i
  );
  if (suffixMatch) {
    const parsed = parseInt(suffixMatch[1], 10);
    if (parsed > 0) return parsed;
  }

  const devanagariMatch = text.match(/\b(\d{1,2})\s*(?:लोगों|लोग|सदस्यों|सदस्य|व्यक्ति)/);
  if (devanagariMatch) {
    const parsed = parseInt(devanagariMatch[1], 10);
    if (parsed > 0) return parsed;
  }

  // Number after group phrase: "family of 5", "group of 4", "party of 6"
  const prefixMatch = lower.match(/\b(?:family|group|team|party)\s+of\s+(\d{1,2})\b/i);
  if (prefixMatch) {
    const parsed = parseInt(prefixMatch[1], 10);
    if (parsed > 0) return parsed;
  }

  return null;
}

function extractTimePreference(text) {
  if (!text || typeof text !== 'string') return { timeOfDay: null, specificHour: null };
  const lower = text.toLowerCase();

  let specificHour = null;
  const amPmMatch = lower.match(/\b(\d{1,2})\s*(am|pm)\b/);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    if (amPmMatch[2] === 'pm' && h < 12) h += 12;
    if (amPmMatch[2] === 'am' && h === 12) h = 0;
    specificHour = h;
  } else {
    const bajeMatch = lower.match(/\b(\d{1,2})\s*baje\b/);
    if (bajeMatch) {
      let h = parseInt(bajeMatch[1], 10);
      if ((lower.includes('shaam') || lower.includes('sham') || lower.includes('raat') || lower.includes('dopahar')) && h < 12) {
        h += 12;
      }
      specificHour = h;
    }
  }

  let timeOfDay = null;
  if (/\b(subah|sbh|morning|mrng|pratah)\b/.test(lower) || text.includes('सुबह') || text.includes('प्रातः')) {
    timeOfDay = 'morning';
  } else if (/\b(dopahar|afternoon)\b/.test(lower) || text.includes('दोपहर')) {
    timeOfDay = 'afternoon';
  } else if (/\b(shaam|sham|shm|evening|tonight|this\s+evening|sandhya|sayan)\b/.test(lower) || text.includes('शाम')) {
    timeOfDay = 'evening';
  } else if (/\b(raat|rat|night)\b/.test(lower) || text.includes('रात')) {
    timeOfDay = 'night';
  }

  return { timeOfDay, specificHour };
}

function detectResponseLanguage(text) {
  if (!text || typeof text !== 'string') return 'hinglish';
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';

  const lower = text.toLowerCase();
  const hinglishCueRx = /\b(kal|kl|kll|aj|aaj|parso|parson|kya|h|hai|hain|ho|hogi|hoga|honge|batao|bataye|batayein|dikhao|dekho|logo|logon|log|liye|mein|me|ko|ke|ka|ki|bheed|mausam|kab|kaise|kitna|kitni|kitne|milega|milegi|chahiye|kro|karo|karein|meri|mera|mere|apni|hamari|wale|wali|kaisa|konsa|kaun|kaunsa|aur|nhi|nahi|sakta|sakte|chhota|bada|accha|achha|namaste|pranam|radhe|sadasya|vyakti)\b/i;

  if (hinglishCueRx.test(lower)) return 'hinglish';
  return 'english';
}

function detectStructuredIntents(message, prevContext = {}) {
  const lower = (message || '').toLowerCase();
  const trimmed = (message || '').trim();

  // Greeting detection (without operational intent)
  const isGreeting =
    /^(tum\s+k[ae]se\s+ho|k[ae]se\s+ho|kaise\s+ho|kya\s+haal|how\s+are\s+you|kya\s+chal\s+raha|aap\s+k[ae]se\s+h[ae]n|aap\s+kaise\s+hain|aap\s+kaun\s+ho|who\s+are\s+you|tum\s+kaun\s+ho|namaste|hello|hi|hey|radhe\s+radhe|jai\s+shri\s+krishna|pranam)\b/i.test(lower) ||
    trimmed.toLowerCase() === 'hi';

  const stopWords = new Set(['status', 'temple', 'cancel', 'family', 'online', 'person', 'timing', 'detail', 'mandir', 'bheed', 'parivaar', 'parivar', 'dikhao', 'dekho', 'karein', 'batao', 'bataye', 'please']);
  const codeWords = message.match(/\b[A-Za-z0-9]{6,7}\b/g) || [];
  const candidateCode = codeWords.find(w => {
    if (stopWords.has(w.toLowerCase())) return false;
    return /\d/.test(w) || /^SEC/i.test(w) || /^TST/i.test(w) || (w === w.toUpperCase() && !/^[A-Za-z]+$/.test(w));
  }) || null;

  // Distinguish "QR pass kya hota hai?" (informational) vs "Meri booking/QR pass valid hai?" (personal)
  const isEducationalConceptQuery =
    /(qr\s*pass|crowd\s*forecast|crowd\s*prediction|fairness|privacy)\s+(kya\s+hota|kya\s+hai|what\s+is|means|mean)/i.test(lower) ||
    /^what\s+is\s+(a\s+)?(qr\s*pass|crowd\s*forecast|family\s*code)/i.test(lower);

  const isBookingLookup = Boolean(
    !isEducationalConceptQuery &&
    (candidateCode ||
      /(meri|mera|mere|my|apni|hamari|humari)\s+.*(booking|bookings|pass|ticket|darshan|kon|kaun)/i.test(lower) ||
      /(booking|bookings|pass|ticket)\s+.*(meri|mera|mere|my|batao|dikhao|check|valid|active|status|kahan|hai|h)/i.test(lower) ||
      /\b(meri|mera|mere|apni|hamari)\s+(kon|kaun|kya|kab|kahan)\s+.*(booking|bookings|pass)/i.test(lower) ||
      /\b(kon|kaun|kya)\s+.*(booking|bookings|pass)\s+.*(meri|mera|mere)/i.test(lower) ||
      /\b(check\s+my\s+booking|show\s+my\s+booking|booking\s+check\s+k[ae]?ro|booking\s+status|apni\s+booking)\b/i.test(lower))
  );

  const wantsWeather = /\b(weather|mausam|barish|baarish|rain|temp|temperature|garmi|thandi|humidity)\b/i.test(lower);
  const wantsCrowd = /\b(bheed|crowd|rush|anuman|busy|congestion|kitne\s+log)\b/i.test(lower) || lower.includes('भीड़');
  const wantsFestival =
    /\b(festival|festivals|tyohar|parv|utsav)\b/i.test(lower) ||
    Object.keys(KNOWN_FESTIVALS_2026).some(f => lower.includes(f));
  const wantsTimings =
    /\b(timing|timings|samay|aarti|arti|opening|closing|hours|khulta|khul|kab\s+khul|band)\b/i.test(lower);
  const wantsGuidance =
    isEducationalConceptQuery ||
    /\b(how\s+to\s+book|booking\s+kaise|kaise\s+book|what\s+to\s+carry|saman|allowed|locker|cloakroom|wheelchair|elderly|vridh|buzurg|senior|gate|entry\s+gates|rules|niyam)\b/i.test(lower);
  const wantsRecommendation = /\b(best|better|accha|achha|compare|recommend|suggest|sahi|konsa|kaun\s+sa|better\s+rahega|peaceful|calm|shant)\b/i.test(lower);

  const hasGroupSignalInTurn = extractGroupSize(message) !== null;
  const hasTimeSignalInTurn = extractTimePreference(message).timeOfDay !== null || extractTimePreference(message).specificHour !== null;
  const hasFollowUpSlotPhrase =
    /\b(wale|abhi\s+bhi|still\s+available|any\s+other|remaining|left)\b/i.test(lower) ||
    (prevContext.lastIntent === 'slots' && (hasGroupSignalInTurn || hasTimeSignalInTurn || /\b(aur|and|what\s+about)\b/i.test(lower)));

  const wantsSlots = Boolean(
    !isBookingLookup &&
    !wantsGuidance &&
    (/\b(slot|slots|seat|seats|khali|khaali|uplabdh|available|availability)\b/i.test(lower) ||
      lower.includes('स्लॉट') ||
      (lower.includes('book') && /\b(open|available|milega|milegi|karna|karein|h|hai|hain|for)\b/i.test(lower)) ||
      hasGroupSignalInTurn ||
      hasFollowUpSlotPhrase ||
      (wantsRecommendation && !wantsCrowd && prevContext.lastIntent === 'slots'))
  );

  // Follow-up like "kal weather aur bheed dekh ke 4 logo ke liye best morning slot batao" sets ALL matching booleans true cleanly!
  const isDomainSpecific =
    isBookingLookup || wantsWeather || wantsCrowd || wantsFestival || wantsTimings || wantsSlots || wantsGuidance;

  return {
    candidateCode,
    isGreeting: isGreeting && !isDomainSpecific,
    isBookingLookup,
    wantsWeather,
    wantsCrowd,
    wantsFestival,
    wantsTimings,
    wantsSlots,
    wantsGuidance,
    wantsRecommendation,
    isEducationalConceptQuery
  };
}

/**
 * Full conversation-aware natural context extraction.
 * Preserves date, visitorCount, and timeOfDay across turns while NEVER preserving stale live seat counts.
 */
function parseNaturalDateContext(queryText, history = [], overrideKolkata = null) {
  const kolkata = overrideKolkata || getKolkataTime();
  const { todayStr, currentHour } = kolkata;

  if (!queryText || typeof queryText !== 'string') {
    return {
      todayStr,
      currentHour,
      dates: [todayStr],
      targetDate: { dateStr: todayStr, original: todayStr, toString() { return todayStr; } },
      comparisonDate: null,
      explicitDateResolved: false,
      invalidDateRequested: null,
      isComparison: false,
      isElderly: false,
      isFamily: false,
      isRain: false,
      timePreference: null,
      timeOfDay: null,
      specificHour: null,
      groupSize: 1,
      visitorCount: 1,
      hasExplicitVisitorCount: false,
      responseLanguage: 'hinglish',
      intents: {}
    };
  }

  let resolvedDatesFromFlow = [];
  let explicitDateResolved = false;
  let invalidDateRequested = null;
  let visitorCount = 1;
  let hasExplicitVisitorCount = false;
  let timeOfDay = null;
  let specificHour = null;
  let lastIntent = null;

  // Replay prior user messages in order to build clean preference context
  const userHistoryTexts = Array.isArray(history)
    ? history
        .filter(item => Array.isArray(item) && item.length === 2 && item[0] === 'user' && typeof item[1] === 'string')
        .map(item => item[1])
    : [];

  for (const prevText of userHistoryTexts) {
    const prevDates = resolveDatesInText(prevText, todayStr, currentHour);
    if (prevDates.dates.length > 0) {
      resolvedDatesFromFlow = prevDates.dates;
      explicitDateResolved = true;
    }

    const prevGroup = extractGroupSize(prevText);
    if (prevGroup !== null) {
      visitorCount = prevGroup;
      hasExplicitVisitorCount = true;
    }

    const prevTime = extractTimePreference(prevText);
    if (prevTime.timeOfDay) {
      timeOfDay = prevTime.timeOfDay;
      if (prevTime.specificHour === null) specificHour = null;
    }
    if (prevTime.specificHour !== null) {
      specificHour = prevTime.specificHour;
    }

    const prevIntents = detectStructuredIntents(prevText, { lastIntent });
    if (prevIntents.wantsSlots) lastIntent = 'slots';
    else if (prevIntents.wantsCrowd) lastIntent = 'crowd';
    else if (prevIntents.wantsWeather) lastIntent = 'weather';
    else if (prevIntents.wantsTimings) lastIntent = 'timings';
    else if (prevIntents.wantsFestival) lastIntent = 'festival';
  }

  // Now evaluate current query text on top of accumulated context
  const currentDates = resolveDatesInText(queryText, todayStr, currentHour);
  if (currentDates.invalidDates.length > 0) {
    invalidDateRequested = currentDates.invalidDates[0];
  }
  if (currentDates.dates.length > 0) {
    resolvedDatesFromFlow = currentDates.dates;
    explicitDateResolved = true;
  }

  const currentGroup = extractGroupSize(queryText);
  if (currentGroup !== null) {
    visitorCount = currentGroup;
    hasExplicitVisitorCount = true;
  }

  const currentTime = extractTimePreference(queryText);
  if (currentTime.timeOfDay) {
    timeOfDay = currentTime.timeOfDay;
    if (currentTime.specificHour === null) specificHour = null;
  }
  if (currentTime.specificHour !== null) {
    specificHour = currentTime.specificHour;
  }

  const intents = detectStructuredIntents(queryText, { lastIntent });
  const responseLanguage = detectResponseLanguage(queryText);

  // For personal booking lookups without explicit date in current message,
  // do not attach previous slot search dates from history.
  if (intents.isBookingLookup && currentDates.dates.length === 0) {
    resolvedDatesFromFlow = [];
    explicitDateResolved = false;
  }

  const sortedDates = resolvedDatesFromFlow.length > 0
    ? Array.from(new Set(resolvedDatesFromFlow)).sort()
    : [todayStr];

  const lower = queryText.toLowerCase();
  const isComparison =
    sortedDates.length > 1 ||
    /\b(compare|better|vs|versus|konsa|kaun\s+sa|dono\s+me)\b/i.test(lower);

  const targetStr = sortedDates[0] || todayStr;
  const compStr = sortedDates.length > 1 ? sortedDates[1] : null;

  return {
    todayStr,
    currentHour,
    dates: sortedDates,
    targetDate: {
      dateStr: targetStr,
      original: targetStr,
      toString() { return targetStr; }
    },
    comparisonDate: compStr
      ? { dateStr: compStr, original: compStr, toString() { return compStr; } }
      : null,
    explicitDateResolved,
    invalidDateRequested,
    isComparison,
    isElderly: /\b(dadi|dada|nani|nana|bujurg|buzurg|elder|senior|old|vridh)\b/i.test(lower),
    isFamily: /\b(family|parivar|parivaar|bacche|bachhe|children|kids)\b/i.test(lower),
    isRain: /\b(baarish|barish|rain|mausam|weather)\b/i.test(lower),
    timePreference: timeOfDay,
    timeOfDay,
    specificHour,
    groupSize: visitorCount,
    visitorCount,
    hasExplicitVisitorCount,
    responseLanguage,
    intents
  };
}

module.exports = {
  parseNaturalDateContext,
  resolveDateFromText,
  resolveDatesInText,
  addDaysToKolkata,
  isValidYMD,
  extractGroupSize,
  extractTimePreference,
  detectResponseLanguage,
  detectStructuredIntents,
  formatKolkataYMD: (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
  KNOWN_FESTIVALS_2026
};
