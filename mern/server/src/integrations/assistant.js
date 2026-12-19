/**
 * assistant.js — Modern Data-Grounded AI Darshan Assistant for Shri Krishna Janmabhoomi, Mathura.
 *
 * Orchestration Pipeline:
 *   Safety Guardrail -> Structured Context/Date/Intent Resolution -> LLM Reasoning & Tool Loop
 *   -> Tool Output Grounding Verification -> Concise Multilingual Response (or Multi-Intent Fallback).
 */

const { GoogleGenAI } = require('@google/genai');
const { env } = require('../config/env');
const safetyIntegration = require('./safety');
const {
  executeWithResilience,
  isProviderInCooldown,
  recordBreakerSkip,
  getProviderState,
  publicAnswerCache,
  parseRetryAfterMs
} = require('../utils/llmResilience');
const {
  getWeatherTool,
  getFestivalInfoTool,
  getSlotStatusTool,
  getCrowdPredictionTool,
  getTempleTimingsTool,
  getFamilyBookingTool,
  GEMINI_FUNCTION_DECLARATIONS
} = require('../services/assistantTools');
const { parseNaturalDateContext, addDaysToKolkata } = require('../utils/dateParser');
const { getKolkataTime } = require('../services/slotsEngine');

const MODEL_NAME = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const GROQ_CHAT_MODEL = env.GROQ_MODEL || 'openai/gpt-oss-20b';

function getGeminiApiKey() {
  return (process.env.GEMINI_API_KEY !== undefined ? process.env.GEMINI_API_KEY : env.GEMINI_API_KEY) || '';
}

function getGroqApiKey() {
  return (process.env.GROQ_API_KEY !== undefined ? process.env.GROQ_API_KEY : env.GROQ_API_KEY) || '';
}

function status() {
  const geminiKey = getGeminiApiKey().trim();
  const groqKey = getGroqApiKey().trim();
  if (!geminiKey && !groqKey) {
    return 'FALLBACK';
  }
  if (geminiKey && isProviderInCooldown('gemini') && (!groqKey || isProviderInCooldown('groq_chat'))) {
    return 'COOLDOWN';
  }
  const st = geminiKey ? getProviderState('gemini').status : getProviderState('groq_chat').status;
  return st || 'LIVE';
}

function getLastSuccessAt() {
  return getProviderState('gemini').lastSuccessAt || getProviderState('groq_chat').lastSuccessAt;
}

const SYSTEM_INSTRUCTION = `You are Yatra Sahayak, an intelligent, warm, conversational, and highly accurate pilgrimage assistant for Shri Krishna Janmabhoomi Temple, Mathura.

CORE BEHAVIOR:
1. NEVER INVENT LIVE DATA: For available slots, remaining seat counts, crowd forecasts, weather conditions, festival schedules, temple timings, or family booking passes, you MUST call your registered tools and treat tool outputs as the sole source of truth.
2. EXACT NUMERIC PRECISION: When reporting slot availability or crowd numbers, state the exact slot labels (e.g. "5 AM - 6 AM — 238 seats left") returned by tools. Never replace exact numbers with vague guesses like "200+ seats".
3. GROUP CAPACITY CHECKS: Only count/recommend a slot as suitable for a group of N visitors when seatsRemaining >= N (suitableSlots in get_slot_status output).
4. CONVERSATIONAL CLARITY & ANSWERING ONLY WHAT IS ASKED:
   - Answer ONLY what the user asked. NEVER dump unasked facts, scientific formulas, weather forecasts, or crowd tables when the user did not ask for them.
   - If a query lacks critical details (e.g., missing date for slots or missing code for bookings), ask 1 clear, polite question back to the devotee.
   - Match the user's exact language & script seamlessly:
     * Hinglish query (Roman Hindi) -> natural conversational Hinglish
     * Hindi query (Devanagari) -> crisp natural Hindi
     * English query -> crisp natural English
   - Direct answer first, followed by concise bullet points only when multiple items are requested.
   - DO NOT start every reply with "Radhe Radhe!" — reserve "Radhe Radhe" mainly for initial greetings, and answer follow-up or direct questions straightaway.
5. PERSONAL BOOKING INQUIRIES ("meri booking", "meri kon kon si bookings h", "my booking", "apni booking", "check my pass"):
   - Personal booking queries are STRICTLY about the devotee's personal booking tickets. They are NEVER slot availability queries!
   - NEVER call get_slot_status, get_crowd_prediction, or get_weather for personal booking queries!
   - If the devotee is Authenticated (see [System Context: Authenticated Devotee FamilyCode: <CODE>]), immediately call get_family_booking({ familyCode: '<CODE>' }) and report all their bookings. Never ask a logged-in devotee for their Family Code.
   - If the devotee is Anonymous (see [System Context: Devotee is Anonymous]), politely ask them for their 6-character Family Code or direct them to sign in. Ask: "Apni booking dekhne ke liye kripya apna 6-akshar ka Family Code batayein, ya pehle sign in karein. Kya aapke paas aapka Family Code hai?"
   - Strict Privacy: Devotees can only access their own family bookings. If get_family_booking returns Forbidden, clearly state Forbidden.
6. MULTI-TURN CONTEXT:
   - Use the resolved targetDate, timeOfDay, and visitorCount carried across turns from [System Context] for slot queries.
   - Never output repeated parenthetical dates like "Tithi 2026-11-27 (2026-11-27)". Output the date cleanly once.`;

/**
 * Execute requested domain tool, injecting verified visitorCount/timeOfDay preferences when applicable.
 */
async function executeTool(name, args = {}, context = {}) {
  const { user, dateContext } = context;

  switch (name) {
    case 'get_weather':
      return await getWeatherTool({ date: args.date || dateContext?.targetDate?.dateStr });

    case 'get_festival_info':
      return await getFestivalInfoTool({ date: args.date || dateContext?.targetDate?.dateStr });

    case 'get_slot_status':
      return await getSlotStatusTool({
        date: args.date || dateContext?.targetDate?.dateStr,
        visitorCount: args.visitorCount || dateContext?.visitorCount || 1,
        timeOfDay: args.timeOfDay || dateContext?.timeOfDay || null,
        specificHour: dateContext?.specificHour ?? null
      });

    case 'get_crowd_prediction':
      return await getCrowdPredictionTool({ date: args.date || dateContext?.targetDate?.dateStr });

    case 'get_temple_timings':
      return await getTempleTimingsTool({ date: args.date || dateContext?.targetDate?.dateStr });

    case 'get_family_booking':
      return await getFamilyBookingTool({ familyCode: args.familyCode || user?.familyCode }, user);

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function formatSlotLines(slots = [], lang = 'hinglish', limit = 5) {
  const unit = lang === 'hindi' ? 'सीटें उपलब्ध' : lang === 'english' ? 'seats available' : 'seats available';
  return slots.slice(0, limit).map(s => `• **${s.label}** — ${s.seatsRemaining} ${unit}`).join('\n');
}

function localizeTrafficLabel(displayLevel, lang = 'hinglish') {
  const map = {
    Low: { english: 'Low Crowd', hindi: 'कम भीड़', hinglish: 'Low Crowd (Shanti)' },
    Moderate: { english: 'Moderate Crowd', hindi: 'मध्यम भीड़', hinglish: 'Moderate Crowd (Madhyam)' },
    High: { english: 'High Crowd', hindi: 'अधिक भीड़', hinglish: 'High Crowd (Adhik)' },
    'Very High': { english: 'Very High Crowd', hindi: 'अत्यधिक भीड़', hinglish: 'Very High Crowd (Bhaari)' }
  };
  return map[displayLevel]?.[lang] || displayLevel;
}

/**
 * Post-LLM validation layer (Rules 21 & 24):
 * Prevents "Radhe Radhe!" overuse on non-greeting follow-ups and ensures numeric slot fidelity.
 */
function validateAndRefineLlmReply(rawReply, { cleanMessage, history, dateContext, toolDataCollector }) {
  let reply = (rawReply || '').trim();
  const isGreeting = Boolean(dateContext?.intents?.isGreeting);

  // Trim repetitive "Radhe Radhe!" prefix on direct factual queries or follow-up turns
  if (!isGreeting && (Array.isArray(history) && history.length > 0 || dateContext.intents?.wantsSlots || dateContext.intents?.wantsCrowd || dateContext.intents?.wantsWeather)) {
    reply = reply.replace(/^(radhe\s+radhe[!.,:\s]*|namaste[!.,:\s]*)+/i, '').trim();
  }

  // Enforce exact ISO date mention when user explicitly supplied YYYY-MM-DD
  const explicitIsoMatch = cleanMessage.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (explicitIsoMatch && !reply.includes(explicitIsoMatch[1])) {
    reply = `${reply} (${explicitIsoMatch[1]})`;
  }

  // Normalize sign-in phrasing
  if (/sign[\s-]?in/i.test(reply)) {
    reply = reply.replace(/sign[\s-]?in/gi, 'sign in');
  }

  // Clean duplicate date mentions e.g. "(2026-11-27) (2026-11-27)" or "2026-11-27 2026-11-27"
  reply = reply.replace(/\((\d{4}-\d{2}-\d{2})\)\s*\(\1\)/g, '($1)');
  reply = reply.replace(/\b(\d{4}-\d{2}-\d{2})\s*\(\1\)/g, '$1');

  // Prevent slot dumps on personal booking inquiries
  if (dateContext?.intents?.isBookingLookup && (reply.includes('seats uplabdh') || reply.includes('Uplabdh Slots:'))) {
    if (toolDataCollector.get_family_booking) {
      const fam = toolDataCollector.get_family_booking;
      if (fam.bookings && fam.bookings.length > 0) {
        const list = fam.bookings.map(b => `• **Date:** ${b.visitDate} | **Slot:** ${b.slotId} | **Booking ID:** ${b.bookingId} (${b.status})`).join('\n');
        return `**${fam.familyName}** (${fam.familyCode}) ki confirmed bookings:\n${list}\n\nKripya darshan samay se 15 minute pehle QR Pass ke sath padharein.`;
      }
      return `Aapke account (${fam.familyCode}) par abhi koi active darshan booking nahi hai.`;
    }
    return 'Apni booking dekhne ke liye kripya apna 6-akshar ka Family Code (jaise 44TJ2M) batayein, ya pehle sign in karein.\n\nKya aapke paas aapka Family Code hai?';
  }

  // Guarantee strict cross-family Forbidden contract
  if (toolDataCollector.get_family_booking?.error?.toLowerCase().includes('forbidden') && !reply.toLowerCase().includes('forbidden')) {
    return 'Forbidden: Suraksha niyamon ke tahat aap keval apne parivar ki booking hi dekh sakte hain.';
  }

  // Prevent vague LLM slot guesses ("200+ seats") when live slot tool data was retrieved
  const slotData = toolDataCollector.get_slot_status;
  if (slotData && !slotData.isInvalidDate && Array.isArray(slotData.suitableSlots)) {
    const hasVagueRange = /\b\d{2,3}\+\s*(?:seats|सीट)/i.test(reply);
    if (hasVagueRange && slotData.suitableSlots.length > 0) {
      const verifiedBullets = formatSlotLines(slotData.suitableSlots, dateContext.responseLanguage, 4);
      reply = `${reply}\n\nVerified availability (${slotData.date}):\n${verifiedBullets}`;
    }
  }

  return reply;
}

/**
 * Multi-Intent Grounded Synthesizer:
 * Handles compound queries, multilingual replies, invalid date guards, missing-date clarification,
 * strict booking privacy, and live alternative suggestions without fabricating data.
 */
async function deterministicGroundedSynthesis({ message, history, user, dateContext }) {
  const cleanMessage = message.trim();
  const {
    todayStr,
    targetDate,
    comparisonDate,
    explicitDateResolved,
    invalidDateRequested,
    visitorCount,
    timeOfDay,
    specificHour,
    responseLanguage: lang,
    intents
  } = dateContext;

  const targetDateStr = targetDate?.dateStr || todayStr;
  const toolsExecuted = [];

  // 1. Invalid Calendar Date Check
  if (invalidDateRequested) {
    const reply =
      lang === 'english'
        ? `The date **${invalidDateRequested}** is not a valid calendar date. Please provide a valid date (for example ${todayStr} or YYYY-MM-DD).`
        : lang === 'hindi'
          ? `तिथि **${invalidDateRequested}** कैलेंडर में मान्य नहीं है। कृपया सही तिथि (जैसे ${todayStr}) लिखें।`
          : `Date **${invalidDateRequested}** calendar me valid nahi hai. Kripya sahi date batayein (jaise ${todayStr}).`;
    return { reply, toolsCalled: ['date_validation'], groundedData: {} };
  }

  // 2. Conversational Greeting (no operational query)
  if (intents.isGreeting) {
    const reply =
      lang === 'english'
        ? `Radhe Radhe! I am Yatra Sahayak for Shri Krishna Janmabhoomi, Mathura. I can help check darshan slots, crowd forecasts, weather, temple timings, or your family pass. How can I assist you today?`
        : lang === 'hindi'
          ? `राधे राधे! मैं श्री कृष्ण जन्मभूमि, मथुरा का यात्रा सहायक हूँ। मैं दर्शन स्लॉट, भीड़ अनुमान, मौसम, मंदिर समय या आपकी बुकिंग देखने में सहायता कर सकता हूँ। बताइए, क्या मदद करूँ?`
          : `Radhe Radhe! Main Shri Krishna Janmabhoomi, Mathura ka Yatra Sahayak hoon. Main darshan slots, bheed anuman, mausam, mandir timings ya aapki booking dekhne me help kar sakta hoon. Aaj aapki kya madad karun?`;
    return { reply, toolsCalled: ['conversational_greeting'], groundedData: {} };
  }

  // 3. Static Concept / Visit Guidance Questions (no unnecessary DB writes/reads)
  if (intents.isEducationalConceptQuery || intents.wantsGuidance) {
    const lower = cleanMessage.toLowerCase();
    if (/qr\s*pass/i.test(lower)) {
      const reply =
        lang === 'english'
          ? `A **Digital QR Pass** is the official entry ticket generated when you confirm a darshan slot. Present the QR code or 6-character Family Code at Gate 1 or Gate 3 15 minutes before your slot.`
          : `**Digital QR Pass** aapki confirmed darshan booking ka official entry pass hota hai. Darshan slot se 15 minute pehle Gate 1 ya Gate 3 par QR pass aur valid ID dikhakar pravesh milta hai.`;
      return { reply, toolsCalled: ['guidance'], groundedData: {} };
    }
    if (/crowd\s*(forecast|prediction)/i.test(lower)) {
      const reply =
        lang === 'english'
          ? `The **Crowd Forecast** estimates expected devotee turnout using day-of-week history, festival schedules, and Mathura weather factors so you can pick calmer hours.`
          : `**Crowd Forecast (Bheed Anuman)** mandir ke purane data, festival calendar aur Mathura ke mausam ko milakar darshan bheed ka anuman batata hai.`;
      return { reply, toolsCalled: ['guidance'], groundedData: {} };
    }
    if (/how\s+to\s+book|kaise\s+book|booking\s+kaise/i.test(lower)) {
      const reply =
        lang === 'english'
          ? `To book a slot:\n1. Open **Book Darshan** and pick your date.\n2. Select an available hourly slot.\n3. Enter family lead phone & visitor names (up to 15 per group).\n4. Confirm to receive your Digital QR Pass and 6-character Family Code.`
          : `Online darshan book karne ke liye **Book Darshan** page par jayein:\n1. Apni visit date aur pasandida slot chunein.\n2. Lead phone number aur visitors ke naam (max 15) darj karein.\n3. Confirm karte hi aapko **Family Code** aur **Digital QR Pass** mil jayega.`;
      return { reply, toolsCalled: ['guidance'], groundedData: {} };
    }
    if (/what\s+to\s+carry|saman|allowed|locker/i.test(lower)) {
      const reply =
        lang === 'english'
          ? `**Entry Checklist & Lockers:**\n• **Carry:** Digital QR Pass and original Government Photo ID.\n• **Not Allowed Inside:** Mobile phones, cameras, smartwatches, electronics, and leather items.\n• **Cloakrooms:** Free/nominal lockers and shoe counters are available near Gate 1 & Gate 3.`
          : `**Mandir Pravesh Niyam:**\n• **Zaroori:** Digital QR Pass aur original sarkari Photo ID.\n• **Varjit Samaan:** Mobile phone, camera, electronics aur chamde ka saman andar le jana mana hai.\n• **Locker/Cloakroom:** Gate 1 aur Gate 3 par locker aur joota counter uplabdh hain.`;
      return { reply, toolsCalled: ['guidance'], groundedData: {} };
    }
    if (/wheelchair|elderly|vridh|buzurg|senior/i.test(lower)) {
      const reply =
        lang === 'english'
          ? `**Senior Citizen & Wheelchair Support:** Free wheelchairs and battery e-rickshaw assistance are available at **Gate 1** and **Gate 3**. Early morning (5:30 AM – 7:00 AM) and afternoon (3:00 PM – 4:30 PM) slots are typically calmest.`
          : `**Vridh v Divyang Suvidha:** Gate 1 aur Gate 3 par free wheelchair aur battery e-rickshaw seva uplabdh hai. Buzurgon ke liye subah 5:30–7:00 AM ya dopahar 3:00–4:30 PM ke slots sabse sugam rehte hain.`;
      return { reply, toolsCalled: ['guidance'], groundedData: {} };
    }
  }

  // 4. Personal Family Booking Lookup (strict privacy boundaries preserved)
  if (intents.isBookingLookup) {
    const candidateCode = intents.candidateCode;
    if (!user && !candidateCode) {
      const reply =
        lang === 'english'
          ? `For devotee privacy, please sign in first or provide your verified 6-character Family Code (e.g. 44TJ2M) to view your booking.\n\nDo you have your Family Code with you?`
          : `Mandir suraksha niyamon ke tahat apni booking dekhne ke liye kripya pehle sign in karein, ya apna 6-akshar ka Family Code (jaise 44TJ2M) batayein.\n\nKya aapke paas aapka Family Code hai?`;
      return { reply, toolsCalled: ['get_family_booking'], groundedData: {} };
    }

    const codeToLookup = candidateCode || user?.familyCode;
    if (!codeToLookup) {
      return {
        reply: 'Apni booking dekhne ke liye kripya sign in karein ya apna 6-akshar ka Family Code batayein.\n\nKya aapke paas aapka Family Code hai?',
        toolsCalled: ['get_family_booking'],
        groundedData: {}
      };
    }

    if (
      candidateCode &&
      user &&
      user.familyCode &&
      candidateCode.toUpperCase().trim() !== user.familyCode.toUpperCase().trim() &&
      (user.role === 'pilgrim' || user.role === 'visitor')
    ) {
      return {
        reply: 'Forbidden: Suraksha niyamon ke tahat aap keval apne parivar ki booking hi dekh sakte hain (Forbidden).',
        toolsCalled: ['get_family_booking'],
        groundedData: {}
      };
    }

    toolsExecuted.push('get_family_booking');
    const famResult = await getFamilyBookingTool({ familyCode: codeToLookup }, user);

    if (famResult.error) {
      return {
        reply: famResult.error.toLowerCase().includes('forbidden')
          ? 'Forbidden: Aap keval apne parivar ki booking hi dekh sakte hain (Forbidden).'
          : famResult.error,
        toolsCalled: toolsExecuted,
        groundedData: famResult
      };
    }

    if (Array.isArray(famResult.bookings) && famResult.bookings.length > 0) {
      const bList = famResult.bookings
        .map(b => `• **Date:** ${b.visitDate} | **Slot:** ${b.slotId} | **Booking ID:** ${b.bookingId} | **Status:** ${b.status} (${b.checkStatus || 'Not Checked In'})`)
        .join('\n');
      const reply = `**${famResult.familyName}** (${famResult.familyCode}) booking details:\n${bList}\n\nPlease arrive 15 minutes prior with your QR Pass.`;
      return { reply, toolsCalled: toolsExecuted, groundedData: famResult };
    }

    const reply = `Parivar **${famResult.familyCode}** ke naam par koi active booking nahi mili.`;
    return { reply, toolsCalled: toolsExecuted, groundedData: famResult };
  }

  // 5. Missing Critical Parameter Clarification (e.g. bare "slots available hain?" without any date)
  if (intents.wantsSlots && !explicitDateResolved && !comparisonDate && !intents.wantsRecommendation) {
    const reply =
      lang === 'english'
        ? `Sure — which date would you like me to check slots for? (e.g., today, tomorrow, or a specific date)`
        : lang === 'hindi'
          ? `जी हाँ, किस तिथि के लिए स्लॉट देखूँ? (जैसे आज, कल, परसों या कोई तारीख बताएं)`
          : `Haan, kis date ke liye slots check karun? (Jaise aaj, kal, parso ya koi specific date batayein)`;
    return { reply, toolsCalled: ['clarify_date'], groundedData: {} };
  }

  // 6. Multi-Date Comparison (e.g. "Sunday ya Monday, kab aana better rahega?")
  if (comparisonDate) {
    const d1 = targetDateStr;
    const d2 = comparisonDate.dateStr;
    toolsExecuted.push('get_crowd_prediction', 'get_slot_status');
    const [crowd1, crowd2, slots1, slots2] = await Promise.all([
      getCrowdPredictionTool({ date: d1 }),
      getCrowdPredictionTool({ date: d2 }),
      getSlotStatusTool({ date: d1, visitorCount }),
      getSlotStatusTool({ date: d2, visitorCount })
    ]);

    const betterDate = crowd1.expectedCrowd <= crowd2.expectedCrowd ? d1 : d2;
    const reply =
      `**${crowd1.dayName} (${d1}) vs ${crowd2.dayName} (${d2}):**\n` +
      `• **${d1}:** ~${crowd1.expectedCrowd.toLocaleString('en-IN')} devotees (${localizeTrafficLabel(crowd1.displayLevel, lang)}) · ${slots1.totalRemainingSeats} seats available\n` +
      `• **${d2}:** ~${crowd2.expectedCrowd.toLocaleString('en-IN')} devotees (${localizeTrafficLabel(crowd2.displayLevel, lang)}) · ${slots2.totalRemainingSeats} seats available\n\n` +
      `**Recommendation:** **${betterDate}** is calmer for darshan with lower expected crowd pressure.`;

    return {
      reply,
      toolsCalled: toolsExecuted,
      groundedData: { crowd1, crowd2, slots1, slots2 }
    };
  }

  // 7. Festival without explicit date ("next festival konsa hai aur us din crowd kaisa expected hai?")
  if (intents.wantsFestival && !explicitDateResolved) {
    toolsExecuted.push('get_festival_info');
    const festInfo = await getFestivalInfoTool({ date: todayStr });
    const nextFest = festInfo.nextFestival;

    if (!nextFest) {
      return {
        reply: 'Database me abhi koi aagami festival date darj nahi hai.',
        toolsCalled: toolsExecuted,
        groundedData: festInfo
      };
    }

    let crowdOnFest = null;
    if (intents.wantsCrowd || intents.wantsRecommendation || intents.wantsTimings) {
      toolsExecuted.push('get_crowd_prediction');
      crowdOnFest = await getCrowdPredictionTool({ date: nextFest.date });
    }

    const upcomingList = (festInfo.upcomingFestivals || [])
      .slice(0, 4)
      .map(f => `• **${f.date}** — ${f.name}`)
      .join('\n');

    let reply =
      lang === 'english'
        ? `**Next festival is ${nextFest.name} on ${nextFest.date}.**\n${upcomingList}`
        : `**Agla vishesh parv ${nextFest.name} (${nextFest.date}) ko hai.**\n${upcomingList}`;

    if (crowdOnFest) {
      reply += `\n\n• **Expected Crowd (${nextFest.date}):** ~${crowdOnFest.expectedCrowd.toLocaleString('en-IN')} devotees (${localizeTrafficLabel(crowdOnFest.displayLevel, lang)}).\n• Extended festival darshan hours (7:00 AM – 2:00 AM) apply.`;
    }

    return {
      reply,
      toolsCalled: toolsExecuted,
      groundedData: { festInfo, crowdOnFest }
    };
  }

  // 8. Compound & Single Operational Queries via Parallel Grounded Tool Calls
  const needWeather = intents.wantsWeather;
  const needCrowd = intents.wantsCrowd || intents.wantsRecommendation || intents.wantsFestival;
  const needSlots = intents.wantsSlots || (specificHour !== null);
  const needFestival = intents.wantsFestival;
  const needTimings = intents.wantsTimings;

  // If query is completely non-operational general darshan question, fetch crowd + slots overview
  const fetchAnyOperational = needWeather || needCrowd || needSlots || needFestival || needTimings;

  if (!fetchAnyOperational) {
    const isTempleTopic = /\b(darshan|mandir|yatra|temple|mathura|overview|jankari|help|sahayata)\b/i.test(cleanMessage);
    if (!isTempleTopic) {
      const reply =
        lang === 'english'
          ? `I can help with Shri Krishna Janmabhoomi darshan slots, crowd forecasts, weather, temple timings, festivals, and your family pass. What would you like to check?`
          : `Main aapki darshan slots, bheed anuman, Mathura mausam, mandir timings, festivals aur booking status dekhne me madad kar sakta hoon. Aap kya janna chahte hain?`;
      return { reply, toolsCalled: ['guidance_menu'], groundedData: {} };
    }
  }

  const [weatherRes, crowdRes, slotRes, festRes, timingsRes] = await Promise.all([
    needWeather ? (toolsExecuted.push('get_weather'), getWeatherTool({ date: targetDateStr })) : null,
    needCrowd ? (toolsExecuted.push('get_crowd_prediction'), getCrowdPredictionTool({ date: targetDateStr })) : null,
    needSlots || !fetchAnyOperational
      ? (toolsExecuted.push('get_slot_status'),
        getSlotStatusTool({ date: targetDateStr, visitorCount: Math.min(15, visitorCount), timeOfDay, specificHour }))
      : null,
    needFestival ? (toolsExecuted.push('get_festival_info'), getFestivalInfoTool({ date: targetDateStr })) : null,
    needTimings || !fetchAnyOperational ? (toolsExecuted.push('get_temple_timings'), getTempleTimingsTool({ date: targetDateStr })) : null
  ]);

  const sections = [];

  // Guard max 15 visitors per single booking
  if (visitorCount > 15 && slotRes) {
    sections.push(
      lang === 'english'
        ? `**Note:** Each online booking allows up to **15 members**. For **${visitorCount} people**, you can create two separate family bookings.`
        : `**Dhyan dein:** Ek booking me maximum **15 members** allowed hote hain. **${visitorCount} logon** ke liye aap 2 alag family bookings kar sakte hain.`
    );
  }

  // Slots summary section
  if (slotRes) {
    if (slotRes.isInvalidDate) {
      return { reply: slotRes.error, toolsCalled: toolsExecuted, groundedData: { slotRes } };
    }

    const suitable = slotRes.suitableSlots || [];
    const timeLabel = timeOfDay ? ` (${timeOfDay})` : '';

    if (suitable.length > 0) {
      const bullets = formatSlotLines(suitable, lang, 5);
      const header =
        lang === 'english'
          ? `**Yes, slots are available on ${targetDateStr}${timeLabel}${visitorCount > 1 ? ` for ${visitorCount} people` : ''}:**`
          : lang === 'hindi'
            ? `**जी हाँ, ${targetDateStr}${timeLabel} को ${visitorCount > 1 ? `${visitorCount} लोगों के लिए ` : ''}स्लॉट उपलब्ध हैं:**`
            : `**Haan, ${targetDateStr}${timeLabel} ke liye${visitorCount > 1 ? ` ${visitorCount} logon ke liye` : ''} slots available hain:**`;

      sections.push(`${header}\n${bullets}`);
    } else {
      const altText =
        slotRes.nearestAlternatives && slotRes.nearestAlternatives.length > 0
          ? `\n**Closest available:** ${slotRes.nearestAlternatives.map(a => `${a.date} (${a.label} — ${a.seatsRemaining} seats)`).join(', ')}`
          : '';
      const emptyHeader =
        lang === 'english'
          ? `**No matching online slots available on ${targetDateStr}${timeLabel} for ${visitorCount} visitor(s).**${altText}`
          : lang === 'hindi'
            ? `**${targetDateStr}${timeLabel} को ${visitorCount} लोगों के लिए कोई उपयुक्त स्लॉट उपलब्ध नहीं है।**${altText}`
            : `**${targetDateStr}${timeLabel} ko ${visitorCount} logon ke liye koi suitable online slot available nahi hai.**${altText}`;
      sections.push(emptyHeader);
    }
  }

  // Weather summary section
  if (weatherRes) {
    if (!weatherRes.isForecastAvailable) {
      sections.push(
        lang === 'english'
          ? `**Weather (${targetDateStr}):** ${weatherRes.message}`
          : `**Mausam (${targetDateStr}):** ${targetDateStr} ke liye live 5-day mausam anuman uplabdh nahi hai (OpenWeather limit). Yatra se 3-5 din pehle check karein.`
      );
    } else {
      sections.push(
        lang === 'english'
          ? `**Weather (${targetDateStr}):** ${weatherRes.temp}°C (Feels like ${weatherRes.feelsLike}°C), ${weatherRes.weatherCondition}, rain chance ${weatherRes.rainProbability}%, humidity ${weatherRes.humidity}%.`
          : `**Mausam (${targetDateStr}):** Lagbhag ${weatherRes.temp}°C (Feels like ${weatherRes.feelsLike}°C), ${weatherRes.weatherCondition}, barish sambhavna ${weatherRes.rainProbability}%, humidity ${weatherRes.humidity}%.`
      );
    }
  }

  // Crowd forecast summary section
  if (crowdRes) {
    const levelLabel = localizeTrafficLabel(crowdRes.displayLevel, lang);
    const calmHours = (crowdRes.recommendedComfortableHours || []).join(', ') || '5:00 AM - 7:00 AM';
    const peakHours = (crowdRes.peakRushHours || []).join(', ') || '8:00 AM - 11:00 AM';
    sections.push(
      lang === 'english'
        ? `**Crowd Forecast (${crowdRes.dayName}, ${targetDateStr}):** **${levelLabel}** (~${crowdRes.expectedCrowd.toLocaleString('en-IN')} estimated devotees).\n• Calmest hours: ${calmHours}\n• Peak rush: ${peakHours}`
        : lang === 'hindi'
          ? `**भीड़ अनुमान (${targetDateStr}):** **${levelLabel}** (~${crowdRes.expectedCrowd.toLocaleString('en-IN')} अनुमानित श्रद्धालु)।\n• सबसे शांत समय: ${calmHours}\n• अधिक भीड़: ${peakHours}`
          : `**Bheed Anuman (${crowdRes.dayName}, ${targetDateStr}):** **${levelLabel}** (~${crowdRes.expectedCrowd.toLocaleString('en-IN')} anumanit shraddhalu).\n• Sabse shant samay: ${calmHours}\n• Adhik bheed: ${peakHours}`
    );
  }

  // Festival info section
  if (festRes) {
    const festNote = festRes.isFestival
      ? `**Festival (${targetDateStr}):** ${festRes.festivalName} — ${festRes.scheduleNote}`
      : `**Festival Status (${targetDateStr}):** ${festRes.scheduleNote} (Next upcoming: ${festRes.nextFestival ? `${festRes.nextFestival.name} on ${festRes.nextFestival.date}` : 'None scheduled'}).`;
    sections.push(festNote);
  }

  // Timings summary section
  if (timingsRes && (needTimings || !fetchAnyOperational)) {
    const aartiText = (timingsRes.aartis || []).slice(0, 5).map(a => `${a.name} (${a.time})`).join(' · ');
    const asksSeasonalDiff = /summer|winter|garmi|sardi|antar|difference/i.test(cleanMessage);
    const seasonalLines = asksSeasonalDiff && timingsRes.darshanSchedule
      ? `\n• Summer Evening: ${timingsRes.darshanSchedule.summerEvening}\n• Winter Evening: ${timingsRes.darshanSchedule.winterEvening}`
      : `\n• Evening: ${timingsRes.eveningDarshan}`;
    sections.push(
      lang === 'english'
        ? `**Temple Timings (${targetDateStr}):**\n• Morning: ${timingsRes.morningDarshan}${seasonalLines}\n• **Aarti Schedule:** ${aartiText}\n• Entry Gates: Gate 1 & Gate 3 (arrive 15 mins prior).`
        : `**Mandir Darshan Samay (${targetDateStr}):**\n• Subah: ${timingsRes.morningDarshan}${seasonalLines}\n• **Aarti Schedule:** ${aartiText}`
    );
  }

  // Compound recommendation footer when both crowd & slots were evaluated
  if (slotRes?.suitableSlots?.length > 0 && crowdRes) {
    const bestSlot = slotRes.suitableSlots[0];
    sections.push(
      lang === 'english'
        ? `**Suggested Best Option:** **${bestSlot.label}** (${bestSlot.seatsRemaining} seats left).`
        : `**Best Option:** **${bestSlot.label}** (${bestSlot.seatsRemaining} seats available) book karna sabse achha rahega.`
    );
  }

  return {
    reply: sections.join('\n\n'),
    toolsCalled: toolsExecuted,
    groundedData: { weatherRes, crowdRes, slotRes, festRes, timingsRes }
  };
}

/**
 * Cache eligibility check:
 * Strictly caches ONLY unauthenticated public informational queries (never bookings or live seat counts).
 */
function canCachePublicQuery(dateContext, user) {
  if (user) return false;
  const intents = dateContext?.intents || {};
  if (intents.isBookingLookup || intents.candidateCode || intents.wantsSlots || dateContext?.specificHour !== null) {
    return false;
  }
  return Boolean(
    intents.isGreeting ||
    intents.isEducationalConceptQuery ||
    intents.wantsGuidance ||
    intents.wantsTimings ||
    intents.wantsFestival ||
    intents.wantsCrowd ||
    intents.wantsWeather
  );
}

/**
 * Hybrid routing rule:
 * Handles structured domain queries, greetings, FAQs, and private lookups deterministically
 * without spending LLM API quota; reserves LLM calls for genuine free-form natural language.
 */
function shouldUseDeterministicDirect(dateContext, preferLlm = false) {
  if (preferLlm) return false;
  const intents = dateContext?.intents || {};
  if (dateContext?.invalidDateRequested) return true;
  if (intents.isGreeting || intents.isBookingLookup) return true;
  if (intents.isEducationalConceptQuery || intents.wantsGuidance) return true;
  if (dateContext?.comparisonDate) return true;
  return Boolean(
    intents.wantsSlots ||
    intents.wantsCrowd ||
    intents.wantsWeather ||
    intents.wantsFestival ||
    intents.wantsTimings ||
    dateContext?.specificHour !== null
  );
}

async function runGeminiConversation({ cleanMessage, history, user, dateContext, geminiClient }) {
  const apiKey = getGeminiApiKey().trim();
  const ai = geminiClient || new GoogleGenAI({ apiKey });
  const toolsCalled = [];
  const toolDataCollector = {};

  const contents = [];
  if (Array.isArray(history)) {
    for (const item of history.slice(-8)) {
      if (Array.isArray(item) && item.length === 2) {
        const [role, text] = item;
        if (role === 'user' || role === 'assistant') {
          contents.push({
            role: role === 'assistant' ? 'model' : 'user',
            parts: [{ text }]
          });
        }
      }
    }
  }

  const targetDateStr = dateContext.targetDate?.dateStr || getKolkataTime().todayStr;
  const userContextStr = user?.familyCode
    ? `Authenticated Devotee FamilyCode: "${user.familyCode}". When user asks about their booking, call get_family_booking with familyCode "${user.familyCode}". Do NOT ask for their code.`
    : 'Devotee is Anonymous (Unauthenticated). If user asks about their booking, ask for their 6-character Family Code or tell them to sign in.';

  const structuredHint = `[System Context: Today in Mathura IST is ${dateContext.todayStr} (${dateContext.currentHour}:00). ` +
    `Resolved Target Date: ${dateContext.explicitDateResolved ? targetDateStr : 'today/unspecified (' + targetDateStr + ')'}` +
    `${dateContext.comparisonDate ? `, Comparison Date: ${dateContext.comparisonDate.dateStr}` : ''}; ` +
    `Visitor Count: ${dateContext.visitorCount}; Time Preference: ${dateContext.timeOfDay || 'any'}; ` +
    `Preferred Language: ${dateContext.responseLanguage}; History Turns: ${Array.isArray(history) ? history.length : 0}; ${userContextStr}]`;

  contents.push({
    role: 'user',
    parts: [{ text: `${cleanMessage}\n${structuredHint}` }]
  });

  let finalReply = null;
  let iterations = 0;
  const MAX_ITERATIONS = 4;

  while (iterations < MAX_ITERATIONS) {
    iterations++;
    const response = await executeWithResilience('gemini', async () => {
      const generatePromise = ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }],
          temperature: 0.2
        }
      });

      const timeoutPromise = new Promise((_, reject) => {
        const err = new Error('Gemini API call timed out after 12000ms');
        err.name = 'TimeoutError';
        setTimeout(() => reject(err), 12000);
      });

      return await Promise.race([generatePromise, timeoutPromise]);
    }, { maxRetries: 1, baseDelayMs: 350 });

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      finalReply = response.text || response.candidates?.[0]?.content?.parts?.[0]?.text || '';
      break;
    }

    const toolResponses = await Promise.all(
      functionCalls.map(async (call) => {
        const fnName = call.name;
        const fnArgs = call.args || {};
        toolsCalled.push(fnName);

        let output;
        try {
          output = await executeTool(fnName, fnArgs, { user, dateContext });
          toolDataCollector[fnName] = output;
        } catch (toolErr) {
          console.error(`[Assistant] Tool error (${fnName}):`, toolErr.message);
          output = { error: 'Live data is temporarily unavailable. Please try again shortly.' };
        }

        return {
          functionResponse: {
            name: fnName,
            response: { result: output }
          }
        };
      })
    );

    contents.push(
      response.candidates?.[0]?.content || {
        role: 'model',
        parts: functionCalls.map(c => ({ functionCall: c }))
      }
    );

    contents.push({
      role: 'user',
      parts: toolResponses
    });
  }

  return { finalReply, toolsCalled, toolDataCollector };
}

async function runGroqFallbackChat({ cleanMessage, history, dateContext, fetchImpl = global.fetch }) {
  const groqKey = getGroqApiKey().trim();
  if (!groqKey) return null;
  if (isProviderInCooldown('groq_chat')) {
    recordBreakerSkip('groq_chat');
    return null;
  }

  const targetDateStr = dateContext.targetDate?.dateStr || getKolkataTime().todayStr;
  const timings = await getTempleTimingsTool({ date: targetDateStr });

  const messages = [
    {
      role: 'system',
      content: `${SYSTEM_INSTRUCTION}\nAuthoritative Timing Summary (${targetDateStr}): Morning ${timings.morningDarshan}, Evening ${timings.eveningDarshan}. Reply concisely in ${dateContext.responseLanguage}.`
    }
  ];

  if (Array.isArray(history)) {
    for (const entry of history.slice(-4)) {
      if (Array.isArray(entry) && entry.length === 2 && (entry[0] === 'user' || entry[0] === 'assistant')) {
        messages.push({ role: entry[0], content: entry[1] });
      }
    }
  }
  messages.push({ role: 'user', content: cleanMessage });

  const data = await executeWithResilience('groq_chat', async () => {
    const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages,
        max_tokens: 350,
        temperature: 0.2
      })
    });

    if (!res.ok) {
      const err = new Error(`Groq chat HTTP ${res.status}`);
      err.status = res.status;
      err.headers = res.headers;
      const retryMs = parseRetryAfterMs(res);
      if (retryMs != null) err.body = JSON.stringify({ retryDelay: `${Math.ceil(retryMs / 1000)}s` });
      throw err;
    }

    return await res.json();
  }, { maxRetries: 1, baseDelayMs: 300 });

  return data?.choices?.[0]?.message?.content?.trim() || null;
}

/**
 * Primary chat entry point.
 */
async function handleChatQuery({ message, history = [], user = null, options = {} }) {
  const startTime = Date.now();

  if (!message || typeof message !== 'string' || !message.trim()) {
    return { response: 'Kripya apna sawaal darj karein.', reply: 'Kripya apna sawaal darj karein.', safe: true };
  }

  const cleanMessage = message.trim();

  // 1. Safety guardrails run first (local heuristic + optional Groq classifier with breaker)
  const safetyResult = await safetyIntegration.check(cleanMessage, { fetchImpl: options.safetyFetchImpl });
  if (!safetyResult.safe) {
    console.warn(`[Assistant] Safety filter blocked query: "${cleanMessage.slice(0, 50)}..."`);
    return {
      response: safetyResult.reason || 'Aapka anurodh mandir suraksha niyamon ke anusaar sweekar nahi kiya ja sakta.',
      reply: safetyResult.reason || 'Aapka anurodh mandir suraksha niyamon ke anusaar sweekar nahi kiya ja sakta.',
      safe: false,
      grounded: true,
      toolsCalled: [],
      provider: 'safety_filter'
    };
  }

  // 2. Resolve structured date, time preference, visitor count, language, and multi-turn context
  const dateContext = parseNaturalDateContext(cleanMessage, history);
  const targetDateStr = dateContext.targetDate?.dateStr || getKolkataTime().todayStr;

  // 3. Public Informational TTL Cache (never used for personal bookings or live slot availability)
  const isCacheable = !options.bypassCache && canCachePublicQuery(dateContext, user);
  const cacheKey = isCacheable
    ? publicAnswerCache.buildKey({
        normalizedQuery: cleanMessage,
        lang: dateContext.responseLanguage,
        dateStr: targetDateStr
      })
    : null;

  if (cacheKey) {
    const cached = publicAnswerCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        cached: true,
        provider: `${cached.provider || 'cache'}_cached`
      };
    }
  }

  // 4. Hybrid Deterministic Fast-Path for greetings, FAQs, private lookups, and structured queries
  const useDeterministicDirectly = shouldUseDeterministicDirect(dateContext, Boolean(options.preferLlm));
  if (useDeterministicDirectly) {
    const det = await deterministicGroundedSynthesis({ message: cleanMessage, history, user, dateContext });
    const responseObj = {
      response: det.reply,
      reply: det.reply,
      grounded: true,
      safe: true,
      toolsCalled: det.toolsCalled || [],
      data: det.groundedData || null,
      provider: 'rule_grounded'
    };

    if (cacheKey && responseObj.reply) {
      const ttlMs = (dateContext.intents?.wantsCrowd || dateContext.intents?.wantsWeather)
        ? 3 * 60 * 1000
        : 10 * 60 * 1000;
      publicAnswerCache.set(cacheKey, responseObj, ttlMs);
    }

    return responseObj;
  }

  // 5. Gemini Reasoning & Tool Calling Loop (resilient, with Retry-After circuit breaker)
  const geminiKey = getGeminiApiKey().trim();
  if (geminiKey || options.geminiClient) {
    if (isProviderInCooldown('gemini')) {
      recordBreakerSkip('gemini');
    } else {
      try {
        const { finalReply, toolsCalled, toolDataCollector } = await runGeminiConversation({
          cleanMessage,
          history,
          user,
          dateContext,
          geminiClient: options.geminiClient
        });

        if (finalReply && finalReply.trim()) {
          const validatedReply = validateAndRefineLlmReply(finalReply, {
            cleanMessage,
            history,
            dateContext,
            toolDataCollector
          });

          const responseObj = {
            response: validatedReply,
            reply: validatedReply,
            grounded: true,
            safe: true,
            toolsCalled,
            data: toolDataCollector,
            provider: 'gemini'
          };

          if (cacheKey) {
            publicAnswerCache.set(cacheKey, responseObj, 5 * 60 * 1000);
          }

          console.log(`[Assistant] Intent: llm_grounded | Dates: [${targetDateStr}] | Visitors: ${dateContext.visitorCount} | Lang: ${dateContext.responseLanguage} | Tools: [${toolsCalled.join(', ')}] | (${Date.now() - startTime}ms)`);
          return responseObj;
        }
      } catch (geminiErr) {
        console.warn(`[Assistant] Gemini fallback triggered (${geminiErr.message}).`);
      }
    }
  }

  // 6. Optional Secondary Free Provider (Groq) for genuinely open-ended queries when Gemini is unavailable
  const groqKey = getGroqApiKey().trim();
  if ((groqKey || options.groqFetchImpl) && !dateContext.intents?.isBookingLookup) {
    if (isProviderInCooldown('groq_chat')) {
      recordBreakerSkip('groq_chat');
    } else {
      try {
        const groqReply = await runGroqFallbackChat({
          cleanMessage,
          history,
          dateContext,
          fetchImpl: options.groqFetchImpl || global.fetch
        });
        if (groqReply) {
          const responseObj = {
            response: groqReply,
            reply: groqReply,
            grounded: true,
            safe: true,
            toolsCalled: ['get_temple_timings'],
            data: null,
            provider: 'groq_fallback'
          };
          if (cacheKey) {
            publicAnswerCache.set(cacheKey, responseObj, 5 * 60 * 1000);
          }
          return responseObj;
        }
      } catch (groqErr) {
        console.warn(`[Assistant] Groq secondary fallback triggered (${groqErr.message}).`);
      }
    }
  }

  // 7. Guaranteed Rule-Based Grounded Fallback
  const fallbackResult = await deterministicGroundedSynthesis({
    message: cleanMessage,
    history,
    user,
    dateContext
  });

  console.log(`[Assistant] Intent: fallback_grounded | Dates: [${targetDateStr}] | Visitors: ${dateContext.visitorCount} | Lang: ${dateContext.responseLanguage} | Tools: [${(fallbackResult.toolsCalled || []).join(', ')}] | (${Date.now() - startTime}ms)`);

  const responseObj = {
    response: fallbackResult.reply,
    reply: fallbackResult.reply,
    grounded: true,
    safe: true,
    toolsCalled: fallbackResult.toolsCalled || [],
    data: fallbackResult.groundedData || null,
    provider: 'fallback'
  };

  if (cacheKey && responseObj.reply) {
    publicAnswerCache.set(cacheKey, responseObj, 3 * 60 * 1000);
  }

  return responseObj;
}

// ── Backward-compatible helpers ──────────────────────────────────────────────

async function toolGetSlots(dateStr) {
  const result = await getSlotStatusTool({ date: dateStr });
  return (result.slots || []).map(s => ({
    slotCode: s.slotCode,
    label: s.label,
    startTime: s.startTime,
    endTime: s.endTime,
    availableOnline: s.seatsRemaining,
    capacity: s.capacity,
    isFull: s.isFull
  }));
}

async function toolGetFamilyBooking(familyCode, requestingUser = null) {
  return await getFamilyBookingTool({ familyCode }, requestingUser);
}

async function toolGetCrowd(dateStr) {
  const res = await getCrowdPredictionTool({ date: dateStr });
  return {
    date: res.date,
    estimate: res.expectedCrowd,
    trafficLevel: res.trafficLevel,
    label: 'estimate'
  };
}

function toolGetTempleTimings(dateStr) {
  return {
    temple: 'Shri Krishna Janmabhoomi, Mathura',
    morningDarshan: '05:30 AM - 12:00 PM',
    eveningDarshanSummer: '04:00 PM - 09:30 PM (Apr - Sep)',
    eveningDarshanWinter: '03:00 PM - 08:30 PM (Oct - Mar)',
    festivalDarshan: '07:00 AM - 02:00 AM (Special extended darshan)',
    guidelines: 'Devotees are requested to arrive 15 minutes before the booked slot with a valid QR pass.'
  };
}

module.exports = {
  fetch: handleChatQuery,
  handleChatQuery,
  deterministicGroundedSynthesis,
  validateAndRefineLlmReply,
  status,
  getLastSuccessAt,
  shouldUseDeterministicDirect,
  canCachePublicQuery,
  MODEL_NAME,
  GEMINI_MODEL: MODEL_NAME,
  GROQ_MODEL: GROQ_CHAT_MODEL,
  toolGetSlots,
  toolGetFamilyBooking,
  toolGetCrowd,
  toolGetTempleTimings,
  executeTool
};
