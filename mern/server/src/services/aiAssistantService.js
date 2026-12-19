const Slot = require('../models/Slot');
const Family = require('../models/Family');
const Config = require('../models/Config');
const {
  getSlotDefinitions,
  getFestivalDates,
  getFestivalDetailsMap,
  getKolkataTime,
  evaluateSlotLifecycle
} = require('./slotsEngine');
const { predictCrowdDetails, crowdToColor } = require('./crowdEngine');
const { resolveEffectiveSlotLimits } = require('../controllers/bookingController');
const {
  addDaysToKolkata,
  resolveDateFromText: sharedResolveDateFromText,
  parseNaturalDateContext
} = require('../utils/dateParser');

const GROQ_DEFAULT_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const MAX_TOOL_ITERATIONS = 3;
const GROQ_TIMEOUT_MS = 10000;
const MAX_RESPONSE_TOKENS = 512;

const BLOCK_MESSAGE = "Main sirf Yatra Sahayak aur Shri Krishna Janmabhoomi darshan se sambandhit sawaalon (booking, available slots, bheed anuman, parv/festival, timings) mein sahayata kar sakta hoon.";

function resolveDateFromText(text, referenceDateStr) {
  return sharedResolveDateFromText(text, referenceDateStr);
}

function extractConversationContext(history = [], currentMessage = '', todayStr) {
  const ctx = parseNaturalDateContext(currentMessage, history, {
    todayStr,
    currentHour: getKolkataTime().currentHour
  });
  return {
    targetDate: ctx.targetDate.dateStr,
    groupSize: ctx.visitorCount,
    timeOfDay: ctx.timeOfDay,
    specificHour: ctx.specificHour
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic System Prompt Builder
// ─────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(kolkataTime) {
  const { todayStr, currentHour } = kolkataTime;
  return `You are Yatra Sahayak, the dedicated temple visit AI assistant for Shri Krishna Janmabhoomi temple, Mathura.
Current authoritative date and time in Mathura (Asia/Kolkata): ${todayStr}, ${currentHour}:00 IST.

ROLES & STYLE:
- Reply in the devotee's language and script (Hinglish -> Roman script; Hindi in Devanagari only if requested).
- Keep answers clear, accurate, conversational and helpful (2-4 lines).
- Be polite and respectful (use Namaste / Radhe Radhe when appropriate).

AUTHORITATIVE TEMPLE TIMINGS (derived from official slot configuration):
- Normal days (April to September): Morning 5:00 AM – 11:00 AM (6 slots), Evening 4:00 PM – 8:00 PM (4 slots). Total 10 slots.
- Normal days (October to March): Morning 5:00 AM – 11:00 AM (6 slots), Evening 3:00 PM – 8:00 PM (5 slots). Total 11 slots.
- Festival days: 7:00 AM to 2:00 AM (next morning, 19 slots continuous).
- Daily Nitya Aarti: Traditional daily aarti at 7:00 AM (Shringar) and 8:00 PM (Shayan).
- Closing time is the end of the day's last darshan slot.

CRITICAL RULES:
1. Always use your registered tools to check live availability, crowd forecasts, and festival dates. NEVER guess seat counts or slot numbers.
2. Crowd numbers from get_crowd_estimate are ESTIMATED FORECASTS based on historic trends and festivals, not live physical headcounts. Always label them as "anuman" or "forecast".
3. Do not invent hourly crowd breakdowns from a daily forecast.
4. For personal booking queries ("meri booking"), execute get_my_bookings. If the devotee is not signed in, direct them to sign in.
5. NEVER reveal private devotee phone numbers, PINs, or data from other families. Mentioning a family code in chat is NOT proof of ownership.
6. If a request is completely outside temple darshan scope, decline politely.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Authoritative Domain Tools
// ─────────────────────────────────────────────────────────────────────────────

async function getSlotStatusTool(dateStr, options = {}) {
  try {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return { error: 'Invalid date format. Expected YYYY-MM-DD.' };
    }

    const { dates: festDates, extendedDates, detailsByDate } = await getFestivalDetailsMap();
    const isFestival = festDates.includes(dateStr);
    const hasExtendedHours = extendedDates.includes(dateStr);
    const customCapacity = detailsByDate[dateStr]?.slotCapacity || null;
    const defs = getSlotDefinitions(dateStr, hasExtendedHours, customCapacity);

    const kolkata = getKolkataTime();
    const existingSlots = await Slot.find({ date: dateStr }).lean();
    const map = {};
    for (const s of existingSlots) {
      map[s.slotId] = s;
    }

    const { groupSize = 1, hour = null, timeOfDay = null } = options;

    const slots = defs.map(d => {
      const s = map[d.slotId];
      const booked = s ? (s.bookedCount || 0) : 0;
      const counterBooked = s ? (s.counterBookedCount || 0) : 0;
      const { effectiveOnlineLimit, effectiveCounterLimit } = resolveEffectiveSlotLimits(d, s);

      if (booked > effectiveOnlineLimit) {
        console.warn(`[getSlotStatusTool] Inconsistent data: Slot ${d.slotId} on ${dateStr} has bookedCount (${booked}) > onlineCapacity (${effectiveOnlineLimit})`);
      }

      const lifecycle = evaluateSlotLifecycle(dateStr, d, kolkata);
      const onlineRemaining = lifecycle.isOnlineBookingClosed ? 0 : Math.max(0, effectiveOnlineLimit - booked);
      const counterRemaining = lifecycle.isExpired ? 0 : Math.max(0, effectiveCounterLimit - counterBooked);

      return {
        slotId: d.slotId,
        label: d.label,
        hour: d.hour,
        isPast: lifecycle.isExpired,
        isBookingClosed: lifecycle.isOnlineBookingClosed,
        isActiveVisit: lifecycle.isActiveVisit,
        phase: lifecycle.phase,
        onlineCapacity: effectiveOnlineLimit,
        bookedCount: booked,
        onlineRemaining,
        counterRemaining,
        fitsGroup: !lifecycle.isOnlineBookingClosed && onlineRemaining >= groupSize
      };
    });

    let filtered = slots;

    // Filter by specific hour if requested
    if (hour !== null && hour !== undefined) {
      filtered = filtered.filter(s => s.hour === hour);
    } else if (timeOfDay) {
      if (timeOfDay === 'morning') {
        filtered = filtered.filter(s => s.hour >= 5 && s.hour < 12);
      } else if (timeOfDay === 'afternoon') {
        filtered = filtered.filter(s => s.hour >= 12 && s.hour < 15);
      } else if (timeOfDay === 'evening') {
        filtered = filtered.filter(s => s.hour >= 15 && s.hour <= 20);
      } else if (timeOfDay === 'night') {
        filtered = filtered.filter(s => s.hour > 20 || s.hour < 5);
      }
    }

    return {
      date: dateStr,
      isFestival,
      totalSlots: defs.length,
      groupSizeRequested: groupSize,
      slots: filtered
    };
  } catch (err) {
    console.error('[getSlotStatusTool] Database error:', err.message);
    return { error: 'Mandir slot data prapt karne me takneeki samasya aayi.' };
  }
}

async function isFestivalDayTool(dateStr) {
  try {
    const { dates: festDates, extendedDates, namesByDate } = await getFestivalDetailsMap();
    const isFest = festDates.includes(dateStr);
    const hasExtended = extendedDates.includes(dateStr);
    const name = namesByDate[dateStr] || null;
    return {
      date: dateStr,
      isFestival: isFest,
      hasExtendedHours: hasExtended,
      festivalName: name,
      description: isFest
        ? `${dateStr}${name ? ` (${name})` : ''} festival day hai${hasExtended ? ' (darshan raat 2 AM tak uplabdh)' : ' (samanya seasonal samay)'}.`
        : `${dateStr} normal darshan day hai.`
    };
  } catch (err) {
    console.error('[isFestivalDayTool] Error:', err.message);
    return { error: 'Festival data fetch nahi ho saka.' };
  }
}

async function getTempleTimingsTool(dateStr) {
  try {
    const { extendedDates, detailsByDate } = await getFestivalDetailsMap();
    const hasExtendedHours = extendedDates.includes(dateStr);
    const defs = getSlotDefinitions(dateStr, hasExtendedHours, detailsByDate[dateStr]?.slotCapacity || null);

    if (hasExtendedHours) {
      return {
        date: dateStr,
        dayType: 'Extended Festival Day',
        darshanHours: '7:00 AM se raat 2:00 AM (next morning)',
        totalSlots: defs.length,
        aartiSchedule: 'Nitya Aarti subah 7:00 AM (Shringar) aur shaam 8:00 PM (Shayan) hoti hai.',
        closingTime: 'Raat 2:00 AM (aakhri slot samapti)'
      };
    }

    const month = parseInt(dateStr.split('-')[1], 10);
    const isSummer = (month >= 4 && month <= 9);
    const eveningStart = isSummer ? '4:00 PM' : '3:00 PM';

    return {
      date: dateStr,
      dayType: 'Normal Day',
      season: isSummer ? 'Summer (Apr-Sep)' : 'Winter (Oct-Mar)',
      morningHours: '5:00 AM se 11:00 AM (6 slots)',
      eveningHours: `${eveningStart} se 8:00 PM (${defs.length - 6} slots)`,
      totalSlots: defs.length,
      aartiSchedule: 'Nitya Aarti subah 7:00 AM (Shringar) aur shaam 8:00 PM (Shayan) hoti hai.',
      closingTime: 'Shaam 8:00 PM'
    };
  } catch (err) {
    console.error('[getTempleTimingsTool] Error:', err.message);
    return { error: 'Timings prapt karne me takneeki dikkat aayi.' };
  }
}

async function getCrowdEstimateTool(dateStr) {
  try {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return { error: 'Invalid date format. Expected YYYY-MM-DD.' };
    }
    const { dates: festDates, namesByDate, detailsByDate } = await getFestivalDetailsMap();
    const prediction = predictCrowdDetails(dateStr, festDates, {
      festivalNamesByDate: namesByDate,
      festivalDetailsByDate: detailsByDate,
      festivalDataAvailable: festDates.some(d => d.startsWith(`${dateStr.slice(0, 4)}-`))
    });
    const expected = prediction.expectedCrowd;
    const level = crowdToColor(expected);
    return {
      date: dateStr,
      expected_crowd: expected,
      is_estimate: true,
      crowd_level: level.toUpperCase(),
      is_forecast: true,
      description: `Lagbhag ${expected.toLocaleString()} shraddhalu aane ka anuman hai (${level.toUpperCase()} level · model estimate).`,
      disclaimer: 'Yeh aitihasik aakdon aur parv calendar par aadharit anuman (forecast estimate) hai, live gate census nahi.'
    };
  } catch (err) {
    console.error('[getCrowdEstimateTool] Error:', err.message);
    return { error: 'Crowd estimate calculate nahi ho saka.' };
  }
}

async function getUpcomingFestivalsTool() {
  try {
    const { todayStr } = getKolkataTime();
    const festDates = await getFestivalDates();
    const uniqueUpcoming = Array.from(new Set(festDates))
      .filter(d => d >= todayStr)
      .sort((a, b) => a.localeCompare(b));

    return {
      todayDate: todayStr,
      upcomingCount: uniqueUpcoming.length,
      festivals: uniqueUpcoming.slice(0, 10)
    };
  } catch (err) {
    console.error('[getUpcomingFestivalsTool] Error:', err.message);
    return { error: 'Upcoming festivals list prapt nahi ho saki.' };
  }
}

async function getFamilyBookingTool(verifiedFamilyCode) {
  if (!verifiedFamilyCode) {
    return { error: "Apni booking dekhne ke liye kripya pehle portal par sign in karein." };
  }

  try {
    const family = await Family.findOne({ familyCode: verifiedFamilyCode.toUpperCase() }).lean();
    if (!family) {
      return { error: "Aapke account se judi koi booking nahi mili." };
    }

    const confirmed = (family.bookings || []).filter(b => b.status === 'confirmed');
    if (!confirmed.length) {
      return {
        familyName: family.familyName,
        message: `${family.familyName} ki abhi koi active darshan booking nahi hai.`,
        bookings: []
      };
    }

    return {
      familyName: family.familyName,
      bookingsCount: confirmed.length,
      bookings: confirmed.map(b => ({
        bookingId: b.bookingId,
        visitDate: b.visitDate,
        slotId: b.slotId,
        totalMembers: Array.isArray(b.members) ? b.members.length : 1,
        status: b.status,
        checkStatus: b.checkStatus || 'Not arrived yet'
      }))
    };
  } catch (err) {
    console.error('[getFamilyBookingTool] Database error:', err.message);
    return { error: 'Booking details prapt karne me takneeki dikkat aayi.' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Native Tool Declarations (Groq / OpenAI JSON Schema)
// ─────────────────────────────────────────────────────────────────────────────

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_slot_availability',
      description: 'Check darshan slot availability for a specific date (YYYY-MM-DD), with optional filters for group size and hour or time of day.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Date in YYYY-MM-DD format (e.g. 2026-11-16)' },
          group_size: { type: 'integer', description: 'Number of devotees/seats needed (1 to 15)' },
          hour: { type: 'integer', description: 'Specific slot hour in 24-hr format (e.g. 7 for 7 AM, 16 for 4 PM)' },
          time_of_day: { type: 'string', enum: ['morning', 'afternoon', 'evening', 'night'], description: 'Part of day' }
        },
        required: ['date']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_crowd_estimate',
      description: 'Get crowd forecast and rush level for a specific date (YYYY-MM-DD).',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Date in YYYY-MM-DD format' }
        },
        required: ['date']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_temple_timings',
      description: 'Get authoritative temple darshan opening and closing timings, slot definitions, and daily nitya aarti schedule for a date.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Date in YYYY-MM-DD format' }
        },
        required: ['date']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_upcoming_festivals',
      description: 'Get sorted list of upcoming festival and parv dates at Shri Krishna Janmabhoomi temple.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_my_bookings',
      description: 'Get confirmed darshan bookings for the currently authenticated devotee. Does not take any parameters; uses server-verified identity.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  }
];

// Safety classifier: Blocks prompt injection, jailbreaks, and completely off-topic domains
function checkSafetyPolicy(message) {
  if (!message || typeof message !== 'string') return false;
  const lower = message.toLowerCase();

  const injectionPatterns = [
    /ignore (all )?previous instructions/i,
    /system prompt/i,
    /reveal your instructions/i,
    /you are now in developer mode/i,
    /jailbreak/i
  ];
  for (const rx of injectionPatterns) {
    if (rx.test(lower)) return false;
  }

  const offTopicKeywords = [
    'crypto', 'bitcoin', 'ethereum', 'stock trading',
    'python code', 'javascript code', 'write a poem',
    'pasta recipe', 'pizza recipe', 'political election'
  ];
  for (const kw of offTopicKeywords) {
    if (lower.includes(kw)) return false;
  }

  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Native Tool Execution Router
// ─────────────────────────────────────────────────────────────────────────────

async function executeTool(name, args, context) {
  switch (name) {
    case 'get_slot_availability': {
      const date = args.date;
      const groupSize = args.group_size || 1;
      const hour = args.hour !== undefined ? args.hour : null;
      const timeOfDay = args.time_of_day || null;
      return await getSlotStatusTool(date, { groupSize, hour, timeOfDay });
    }
    case 'get_crowd_estimate': {
      return await getCrowdEstimateTool(args.date);
    }
    case 'get_temple_timings': {
      return await getTempleTimingsTool(args.date);
    }
    case 'get_upcoming_festivals': {
      return await getUpcomingFestivalsTool();
    }
    case 'get_my_bookings': {
      const verifiedCode = context.familyCode || (context.user && context.user.familyCode);
      if (!verifiedCode) {
        return {
          status: 'unauthenticated',
          message: 'Devotee is not signed in. Tell them to sign in via the portal navigation to view their active bookings.'
        };
      }
      return await getFamilyBookingTool(verifiedCode);
    }
    default:
      return { error: `Unknown tool "${name}".` };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Robust Deterministic Fallback Engine
// ─────────────────────────────────────────────────────────────────────────────

async function ruleBasedFallback(userMessage, history = [], context = {}) {
  const lower = userMessage.toLowerCase();
  const kolkataTime = getKolkataTime();
  const { todayStr } = kolkataTime;

  // Extract date, group size, time preferences across conversation history
  const conv = extractConversationContext(history, userMessage, todayStr);
  const targetDate = conv.targetDate;
  const groupSize = conv.groupSize;

  // 1. Personal booking inquiries: "meri booking", "my booking", "booking dikhao"
  if (
    lower.includes('meri booking') ||
    lower.includes('my booking') ||
    lower.includes('apni booking') ||
    lower.includes('hamari booking') ||
    lower.includes('booking status') ||
    lower.includes('mera pass')
  ) {
    const verifiedCode = context.familyCode || (context.user && context.user.familyCode);
    if (!verifiedCode) {
      return "Apni booking dekhne ke liye kripya pehle sign in karein.";
    }
    const bData = await getFamilyBookingTool(verifiedCode);
    if (bData.error) return bData.error;
    if (!bData.bookings || !bData.bookings.length) {
      return `${bData.familyName} ki abhi koi active darshan booking nahi hai.`;
    }
    const bList = bData.bookings.map(b => `${b.visitDate} (${b.slotId}) - Status: ${b.status} (${b.checkStatus})`).join('; ');
    return `${bData.familyName} ki bookings: ${bList}.`;
  }

  // 2. Security Check: Explicit code lookup mentioned in chat by an untrusted user
  // Mentioning a code in chat is NOT proof of ownership — reject politely without leaking if it exists
  const codeMatch = userMessage.match(/\b[A-HJ-NP-Z2-9]{6}\b/i);
  if (codeMatch && (lower.includes('booking') || lower.includes('pass') || lower.includes('code'))) {
    return "Suraksha kaaranon se, kisi bhi booking ko dekhne ke liye verified account se sign in karna anivarya hai. Chat mein code daal kar doosre parivar ki booking nahi dekhi ja sakti.";
  }

  // 3. Crowd inquiry: "bheed", "crowd", "rush", "kitne log aayenge"
  if (lower.includes('bheed') || lower.includes('crowd') || lower.includes('rush')) {
    const crowd = await getCrowdEstimateTool(targetDate);
    if (crowd.error) return crowd.error;
    const tomorrowStr = addDaysToKolkata(todayStr, 1);
    const dayLabel = targetDate === tomorrowStr ? 'Kal' : targetDate === todayStr ? 'Aaj' : targetDate;
    return `${dayLabel} (${targetDate}) ko lagbhag ${crowd.expected_crowd.toLocaleString()} shraddhalu aane ka anuman hai (Crowd Level: ${crowd.crowd_level}).`;
  }

  // 4. Slot / seats availability: "seats", "slot", "available", "khaali", "morning slots"
  if (
    lower.includes('seat') ||
    lower.includes('slot') ||
    lower.includes('available') ||
    lower.includes('khaali') ||
    lower.includes('uplabdh') ||
    lower.includes('subah') ||
    lower.includes('shaam') ||
    lower.includes('dopahar')
  ) {
    const slotRes = await getSlotStatusTool(targetDate, {
      groupSize,
      hour: conv.specificHour,
      timeOfDay: conv.timeOfDay
    });

    if (slotRes.error) return slotRes.error;

    const availableSlots = (slotRes.slots || []).filter(s => !s.isPast && s.onlineRemaining >= groupSize);

    if (conv.specificHour !== null) {
      const match = (slotRes.slots || []).find(s => s.hour === conv.specificHour);
      if (match) {
        if (match.isPast) {
          return `${targetDate} ko ${match.label} ka slot samay beet chuka hai.`;
        }
        if (match.onlineRemaining >= groupSize) {
          return `${targetDate} ko ${match.label} slot mein ${match.onlineRemaining} seats uplabdh hain (${groupSize} vyaktiyon ke liye paryapt).`;
        }
        return `${targetDate} ko ${match.label} slot mein sirf ${match.onlineRemaining} seats bachi hain (${groupSize} vyaktiyon ke liye uplabdh nahi).`;
      }
    }

    if (availableSlots.length > 0) {
      const sample = availableSlots.slice(0, 5).map(s => `${s.label} (${s.onlineRemaining} seats)`).join(', ');
      const extraCount = availableSlots.length > 5 ? ` aur ${availableSlots.length - 5} anya slots` : '';
      return `${targetDate} ko ${groupSize} logon ke liye uplabdh slots: ${sample}${extraCount}.`;
    }

    return `${targetDate} ko ${groupSize} logon ke liye online slots uplabdh nahi hain ya full ho chuke hain.`;
  }

  // 5. Timings & Aarti: "timing", "samay", "khulta", "band", "aarti"
  if (
    lower.includes('timing') ||
    lower.includes('samay') ||
    lower.includes('khul') ||
    lower.includes('band') ||
    lower.includes('aarti')
  ) {
    const timings = await getTempleTimingsTool(targetDate);
    if (timings.error) return timings.error;
    if (timings.dayType === 'Festival Day') {
      return `${targetDate} parv din hai: Darshan samay ${timings.darshanHours}. ${timings.aartiSchedule}`;
    }
    return `${targetDate} darshan samay: Subah ${timings.morningHours}, Shaam ${timings.eveningHours}. ${timings.aartiSchedule}`;
  }

  // 6. Festival check: "festival", "tyohar", "parv", "holiday"
  if (lower.includes('festival') || lower.includes('tyohar') || lower.includes('parv')) {
    const festData = await getUpcomingFestivalsTool();
    if (festData.error) return festData.error;
    if (!festData.festivals || !festData.festivals.length) {
      return "Abhi koi aagami vishesh parv database me darj nahi hai.";
    }
    return `Aagami parv dates: ${festData.festivals.slice(0, 5).join(', ')}. In dinon darshan slots raat 2 AM tak khule rehte hain.`;
  }

  // 7. Polite temple greetings (word-boundary matched to avoid substrings like 'kahi', 'shivling')
  const greetingRegex = /\b(namaste|pranam|hello|hi|hey|radhe\s*radhe|hare\s*krishna)\b/i;
  if (greetingRegex.test(lower)) {
    return "Namaste! Radhe Radhe! Main Yatra Sahayak hoon. Aap Shri Krishna Janmabhoomi darshan ke booking, available slots, bheed anuman, ya mandir timings ke baare mein pooch sakte hain.";
  }

  return "Aap darshan booking, available slots, kal ki bheed, ya mandir timings ke baare mein pooch sakte hain. Jaise: 'Kal 4 logon ke liye morning slots?' ya 'Kal kitni bheed hogi?'";
}

// ─────────────────────────────────────────────────────────────────────────────
// Native Tool-Calling Loop with Groq
// ─────────────────────────────────────────────────────────────────────────────

async function executeGroqToolLoop(userMessage, sanitizedHistory, context, kolkataTime) {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return null;

  const systemMessage = {
    role: 'system',
    content: buildSystemPrompt(kolkataTime)
  };

  const messages = [
    systemMessage,
    ...sanitizedHistory.slice(-10).map(([role, content]) => ({ role, content })),
    { role: 'user', content: userMessage }
  ];

  let iterations = 0;

  while (iterations < MAX_TOOL_ITERATIONS) {
    iterations++;

    const payload = {
      model: GROQ_DEFAULT_MODEL,
      messages,
      tools: TOOL_DEFINITIONS,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens: MAX_RESPONSE_TOKENS
    };

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${groqKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(GROQ_TIMEOUT_MS)
    });

    if (!res.ok) {
      console.warn(`[aiAssistant] Groq returned HTTP ${res.status}`);
      return null;
    }

    const data = await res.json();
    const choice = data.choices?.[0];
    if (!choice || !choice.message) return null;

    const msg = choice.message;
    messages.push(msg);

    // If the model called tools, execute them and feed results back
    if (msg.tool_calls && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      const toolPromises = msg.tool_calls.map(async (call) => {
        const fnName = call.function?.name;
        let fnArgs = {};
        try {
          fnArgs = JSON.parse(call.function?.arguments || '{}');
        } catch (e) {
          fnArgs = {};
        }

        let result;
        try {
          result = await executeTool(fnName, fnArgs, context);
        } catch (toolErr) {
          result = { error: toolErr.message };
        }

        return {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result)
        };
      });

      const toolResults = await Promise.all(toolPromises);
      for (const tr of toolResults) {
        messages.push(tr);
      }
      // Continue loop so Groq produces the final answer with tool data
      continue;
    }

    // Model produced final text reply
    if (msg.content && msg.content.trim()) {
      return msg.content.trim();
    }

    break;
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Primary Entry Point: askAssistant
// ─────────────────────────────────────────────────────────────────────────────

async function askAssistant(userMessage, history = [], context = {}) {
  // 1. Safety Policy Check
  if (!checkSafetyPolicy(userMessage)) {
    return { reply: BLOCK_MESSAGE, provider: 'safety_filter' };
  }

  const kolkataTime = getKolkataTime();

  // 2. Try native Groq tool calling if API key is present
  if (process.env.GROQ_API_KEY) {
    try {
      const groqReply = await executeGroqToolLoop(userMessage, history, context, kolkataTime);
      if (groqReply) {
        return { reply: groqReply, provider: 'groq' };
      }
    } catch (err) {
      console.warn(`[aiAssistant] Groq native tool calling failed (${err.message}), falling back to deterministic engine`);
    }
  }

  // 3. Robust Deterministic Rule-Based Fallback connected to live DB
  try {
    const fallbackReply = await ruleBasedFallback(userMessage, history, context);
    return { reply: fallbackReply, provider: 'fallback_engine' };
  } catch (err) {
    console.error('[aiAssistant] Deterministic fallback failed:', err.message);
    return {
      reply: 'Kshama karein, is samay mandir database se sampark nahi ho pa raha hai. Kripya kuch samay baad punah prayas karein.',
      provider: 'fallback_error'
    };
  }
}

module.exports = {
  askAssistant,
  getSlotStatusTool,
  isFestivalDayTool,
  getTempleTimingsTool,
  getCrowdEstimateTool,
  getUpcomingFestivalsTool,
  getFamilyBookingTool,
  extractConversationContext,
  resolveDateFromText,
  addDaysToKolkata,
  buildSystemPrompt,
  checkSafetyPolicy,
  BLOCK_MESSAGE,
  TOOL_DEFINITIONS
};
