/**
 * test-festival-weather-calendar.js — Comprehensive Verification Suite for
 * Festival Management, Weather IST Mapping, Crowd Prediction, Year Rollover & Admin Controls.
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';

const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { connectDB, disconnectDB } = require('../src/config/db');
const { app } = require('../src/index');
const Festival = require('../src/models/Festival');
const Config = require('../src/models/Config');
const WeatherCache = require('../src/models/WeatherCache');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');
const User = require('../src/models/User');
const festivalsIntegration = require('../src/integrations/festivals');
const weatherIntegration = require('../src/integrations/weather');
const { invalidateFestivalCache, getSlotDefinitions, getSlotTimeBounds, evaluateSlotLifecycle, getKolkataTime } = require('../src/services/slotsEngine');
const { createBooking, cancelBooking, getSlots } = require('../src/controllers/bookingController');
const { bookAtCounter } = require('../src/controllers/counterController');
const { lookupFamilyPass } = require('../src/controllers/checkinController');
const { predictCrowdDetails } = require('../src/services/crowdEngine');
const { resetAllResilienceState } = require('../src/utils/llmResilience');
const mathuraPanchangEngine = require('../src/services/mathuraPanchangEngine');

let passed = 0;
function pass(label) {
  passed++;
  console.log(`[PASS] ${label}`);
}

async function run() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   FESTIVAL, WEATHER & CROWD CALENDAR VERIFICATION SUITE    ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();

  const prevFestKey = process.env.FESTIVAL_API_KEY;
  const prevExtSync = process.env.FESTIVAL_EXTERNAL_SYNC;
  const prevOwKey = process.env.OPENWEATHER_API_KEY;
  const origFetch = global.fetch;

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // Seed admin and staff for route auth tests
    const adminUser = `test_fw_admin_${Date.now()}`;
    const adminPass = crypto.randomBytes(12).toString('hex');
    const staffUser = `test_fw_staff_${Date.now()}`;
    const staffPass = crypto.randomBytes(12).toString('hex');
    await User.create({ username: adminUser, passwordHash: await bcrypt.hash(adminPass, 10), name: 'FW Admin', role: 'admin' });
    await User.create({ username: staffUser, passwordHash: await bcrypt.hash(staffPass, 10), name: 'FW Staff', role: 'staff' });

    const adminLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: adminUser, password: adminPass })
    });
    const adminToken = (await adminLogin.json()).token;

    const staffLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: staffUser, password: staffPass })
    });
    const staffToken = (await staffLogin.json()).token;

    // ── 1. Empty MongoDB + Disabled/Missing FESTIVAL_API_KEY -> Zero External Calls & Offline Verified ──
    await Promise.all([Festival.deleteMany({}), Config.deleteMany({}), WeatherCache.deleteMany({}), Slot.deleteMany({})]);
    invalidateFestivalCache();
    delete process.env.FESTIVAL_API_KEY;
    delete process.env.FESTIVAL_EXTERNAL_SYNC;
    delete process.env.OPENWEATHER_API_KEY;
    festivalsIntegration.resetIntegrationState();
    weatherIntegration.resetIntegrationState();
    resetAllResilienceState();

    let unconfiguredExternalCalls = 0;
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) unconfiguredExternalCalls++;
      return origFetch(url, opts);
    };

    // Even if an obsolete leftover FESTIVAL_API_KEY exists, external calls MUST stay OFF unless FESTIVAL_EXTERNAL_SYNC=true
    process.env.FESTIVAL_API_KEY = 'stale_leftover_obsolete_key';
    festivalsIntegration.resetIntegrationState();
    const syncDisabled2026 = await festivalsIntegration.syncFestivals({ year: 2026, force: true });
    assert.strictEqual(syncDisabled2026.success, true);
    assert.strictEqual(syncDisabled2026.externalApiStatus, 'DISABLED');
    assert.strictEqual(syncDisabled2026.status, 'OFFLINE VERIFIED');
    assert.strictEqual(unconfiguredExternalCalls, 0, 'External ShubhAI API must not be called when opted out despite stale key');
    delete process.env.FESTIVAL_API_KEY;
    festivalsIntegration.resetIntegrationState();

    const dec2026Res = await fetch(`${baseUrl}/calendar/month?year=2026&month=12`);
    assert.strictEqual(dec2026Res.status, 200);
    const dec2026 = await dec2026Res.json();
    assert.strictEqual(dec2026.festivalDataStatus, 'OFFLINE VERIFIED');
    assert.strictEqual(dec2026.externalApiStatus, 'DISABLED');
    const dec20 = dec2026.days.find(d => d.dateStr === '2026-12-20');
    assert(Array.isArray(dec20.festivalNames) && dec20.festivalNames.length >= 2, 'Same-date multi-festivals (Mokshada Ekadashi & Gita Jayanti) must preserve names');
    const dec19 = dec2026.days.find(d => d.dateStr === '2026-12-19');
    const dec18 = dec2026.days.find(d => d.dateStr === '2026-12-18');
    const dec17 = dec2026.days.find(d => d.dateStr === '2026-12-17');
    const dec04 = dec2026.days.find(d => d.dateStr === '2026-12-04');
    const dec31 = dec2026.days.find(d => d.dateStr === '2026-12-31');
    assert.strictEqual(dec20.isFestival, true, '2026-12-20 must be festival (Gita Jayanti / Mokshada Ekadashi)');
    assert.strictEqual(dec20.level, 'red');
    assert.strictEqual(dec20.isEstimate, true, 'Calendar days must explicitly carry isEstimate: true');
    assert.strictEqual(dec19.level, 'red', '2026-12-19 (1 day before major festival) must be red');
    assert.strictEqual(dec18.level, 'yellow', '2026-12-18 (2 days before major festival) must be yellow');
    assert.strictEqual(dec17.level, 'yellow', '2026-12-17 (3 days before major festival) must be yellow');
    // General Ekadashi observance (Dec 4 Utpanna Ekadashi & Jan 3 Saphala Ekadashi) must not artificially turn major red
    assert.strictEqual(dec04.isFestival, true);
    assert.strictEqual(dec04.crowdImpact, 'observance');
    assert.strictEqual(dec04.level, 'green', 'General observance (Utpanna Ekadashi) must not become major crowd spike');
    assert.strictEqual(dec31.level, 'green', 'Minor Jan 3 Ekadashi must not artificially inflate Dec 31 into yellow/red');
    assert(dec20.reason && dec20.reason.includes('Mokshada Ekadashi'));
    pass('1. December 2026 offline calendar on empty DB loads OFFLINE VERIFIED with zero external API calls');

    // ── 2. Jan 2027 Rollover, Leap Year 2028, 2029 Adhik Maas & Unsupported 2045 Safety ──
    const jan2027Res = await fetch(`${baseUrl}/calendar/month?year=2027&month=1`);
    assert.strictEqual(jan2027Res.status, 200);
    const jan2027 = await jan2027Res.json();
    assert.strictEqual(jan2027.festivalDataStatus, 'OFFLINE VERIFIED');
    const jan03 = jan2027.days.find(d => d.dateStr === '2027-01-03');
    const jan12 = jan2027.days.find(d => d.dateStr === '2027-01-12');
    const jan15 = jan2027.days.find(d => d.dateStr === '2027-01-15');
    assert.strictEqual(jan03.isFestival, true, '2027-01-03 Saphala Ekadashi must be active');
    assert.strictEqual(jan03.hasExtendedHours, false, 'Routine Ekadashi must not extend temple hours to 2 AM');
    assert.strictEqual(jan15.isFestival, true, '2027-01-15 Makar Sankranti must be active');
    assert.strictEqual(jan15.level, 'red');
    assert.strictEqual(jan12.level, 'yellow', '3 days before major Makar Sankranti must reflect yellow proximity');

    // 2028 leap year & verified Mathura regional dates (Janmashtami 2028-08-13, Radhashtami 2028-08-27)
    const feb2028 = await (await fetch(`${baseUrl}/calendar/month?year=2028&month=2`)).json();
    assert.strictEqual(feb2028.days.length, 29, '2028 leap year February must contain 29 days');
    assert(['PARTIAL COVERAGE', 'REVIEW REQUIRED', 'OFFLINE VERIFIED'].includes(feb2028.festivalDataStatus));
    const aug2028 = await (await fetch(`${baseUrl}/calendar/month?year=2028&month=8`)).json();
    const janm2028 = aug2028.days.find(d => d.dateStr === '2028-08-13');
    const radha2028 = aug2028.days.find(d => d.dateStr === '2028-08-27');
    assert.strictEqual(janm2028.isFestival, true);
    assert(janm2028.festivalName.includes('Janmashtami'), '2028-08-13 must be Vaishnava Janmashtami');
    assert.strictEqual(janm2028.hasExtendedHours, true);
    assert.strictEqual(radha2028.isFestival, true);
    assert(radha2028.festivalName.includes('Radhashtami'), '2028-08-27 must be Mathura Radhashtami');

    // 2029 Adhik Chaitra Maas handling (2029-03 should show Papmochani & Padmini Ekadashi; Ram Navami falls on 2029-04-23)
    const mar2029 = await (await fetch(`${baseUrl}/calendar/month?year=2029&month=3`)).json();
    assert(['CALCULATED', 'REVIEW REQUIRED', 'PARTIAL COVERAGE'].includes(mar2029.festivalDataStatus));
    const mar26 = mar2029.days.find(d => d.dateStr === '2029-03-26');
    assert.strictEqual(mar26.isFestival, true);
    assert(/Padmini|Adhik/i.test(mar26.festivalName || ''), `Expected Padmini (Adhik) Ekadashi on 2029-03-26, got ${mar26.festivalName}`);
    const apr2029 = await (await fetch(`${baseUrl}/calendar/month?year=2029&month=4`)).json();
    const ramNavami2029 = apr2029.days.find(d => d.festivalName && d.festivalName.includes('Ram Navami'));
    assert(ramNavami2029 && ramNavami2029.dateStr === '2029-04-23', 'Ram Navami 2029 after Adhik Chaitra must fall in Shuddha Chaitra (2029-04-23)');

    // Out-of-horizon far future year (2045) must explicitly report UNAVAILABLE / incomplete & NEVER fabricate dates
    const jan2045Res = await fetch(`${baseUrl}/calendar/month?year=2045&month=1`);
    const jan2045 = await jan2045Res.json();
    assert.strictEqual(jan2045.festivalDataStatus, 'UNAVAILABLE');
    assert.strictEqual(jan2045.festivalCountForYear, 0);
    assert(jan2045.days.every(d => d.isFestival === false && d.dataStatus === 'incomplete' && d.isEstimate === true));
    pass('2. Jan 2027, Leap 2028 Mathura regional, 2029 Adhik Chaitra & UNAVAILABLE 2045 horizon checks verified');

    // ── 3. Error Classification (401, 403, 429, invalid JSON, outage) & Year Isolation ──
    // Seed custom 2026 date to prove failed syncs preserve existing data and never delete another year
    await festivalsIntegration.addFestivalDate('2026-12-28', 2026, 'Custom Temple Mahotsav');

    // 3a. HTTP 401 -> INVALID_KEY diagnostic warning + preserves offline OFFLINE VERIFIED dates (never falsely LIVE)
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) {
        return { ok: false, status: 401, text: async () => JSON.stringify({ error: 'Invalid or inactive API key.' }) };
      }
      return origFetch(url, opts);
    };
    process.env.FESTIVAL_EXTERNAL_SYNC = 'true';
    process.env.FESTIVAL_API_KEY = 'invalid_test_key_401';
    festivalsIntegration.resetIntegrationState();
    const res401 = await festivalsIntegration.syncFestivals({ year: 2026, force: true });
    assert.strictEqual(res401.success, false);
    assert.notStrictEqual(res401.status, 'LIVE API', 'Invalid API key must never report LIVE API');
    assert.strictEqual(res401.externalApiStatus, 'INVALID_KEY');
    assert.strictEqual(res401.errorType, 'INVALID_KEY');
    assert(res401.dates.includes('2026-12-28'), '401 must preserve existing 2026 dates');

    // 3b. HTTP 403 -> EXPIRED_KEY
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) {
        return { ok: false, status: 403, text: async () => JSON.stringify({ error: 'API key subscription expired' }) };
      }
      return origFetch(url, opts);
    };
    process.env.FESTIVAL_API_KEY = 'expired_test_key_403';
    festivalsIntegration.resetIntegrationState();
    const res403 = await festivalsIntegration.syncFestivals({ year: 2026, force: true });
    assert.strictEqual(res403.errorType, 'EXPIRED_KEY');

    // 3c. HTTP 429 -> RATE_LIMITED + cooldown avoids repeat calls
    let shubhCalls = 0;
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) {
        shubhCalls++;
        return {
          ok: false,
          status: 429,
          headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? '120' : null) },
          text: async () => 'Too Many Requests'
        };
      }
      return origFetch(url, opts);
    };
    process.env.FESTIVAL_API_KEY = 'ratelimit_test_key_429';
    festivalsIntegration.resetIntegrationState();
    const res429 = await festivalsIntegration.syncFestivals({ year: 2026, force: true });
    assert.strictEqual(res429.errorType, 'RATE_LIMITED');
    await festivalsIntegration.syncFestivals({ year: 2026, force: false });
    assert.strictEqual(shubhCalls, 1, 'Cooldown must skip redundant repeated API calls');

    // 3d. Live valid sync for 2027 must NOT delete 2026 dates
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live') && String(url).includes('year=2027')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            festivals: [
              { date: '2027-01-15', name: 'Makar Sankranti' },
              { date: '2027-08-25', name: 'Janmashtami' }
            ]
          })
        };
      }
      return origFetch(url, opts);
    };
    process.env.FESTIVAL_API_KEY = 'valid_test_key_2027';
    festivalsIntegration.resetIntegrationState();
    const res2027Live = await festivalsIntegration.syncFestivals({ year: 2027, force: true });
    assert.strictEqual(res2027Live.success, true);
    assert(['LIVE API', 'REVIEW REQUIRED'].includes(res2027Live.status));
    assert.strictEqual(res2027Live.externalApiStatus, 'LIVE');
    const doc2026After = await Festival.findOne({ year: 2026 }).lean();
    assert(doc2026After.dates.includes('2026-12-28'), 'Syncing 2027 must not delete 2026 festival dates');

    // 3e. Malformed / invalid response & network outage preserve existing 2027 dates
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) {
        return { ok: true, status: 200, json: async () => ({ festivals: [{ date: 'bad-date' }, { date: '2026-01-01' }] }) };
      }
      return origFetch(url, opts);
    };
    const resInvalidPayload = await festivalsIntegration.syncFestivals({ year: 2027, force: true });
    assert.strictEqual(resInvalidPayload.success, false);
    assert.strictEqual(resInvalidPayload.errorType, 'INVALID_RESPONSE');
    assert(resInvalidPayload.dates.includes('2027-08-25'), 'Invalid payload must preserve previous 2027 dates');

    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live')) throw new Error('ENOTFOUND shubh.live');
      return origFetch(url, opts);
    };
    const resOutage = await festivalsIntegration.syncFestivals({ year: 2027, force: true });
    assert.strictEqual(resOutage.errorType, 'NETWORK_ERROR');
    assert(resOutage.dates.includes('2027-08-25'), 'Network outage must preserve previous 2027 dates');
    pass('3. Classified 401/403/429/invalid-response/outage errors, cooldown, and cross-year preservation verified');

    // ── 4. Weather Asia/Kolkata Conversion, Caching & Graceful Fallback ────
    await WeatherCache.deleteMany({});
    weatherIntegration.resetIntegrationState();
    resetAllResilienceState();

    // 2027-01-14T20:00:00Z = 2027-01-15 01:30 IST (outside 5..21h)
    // 2027-01-15T00:00:00Z = 2027-01-15 05:30 IST (inside 5..21h, rainy 90% pop!)
    // 2027-01-15T12:00:00Z = 2027-01-15 17:30 IST (inside 5..21h, rainy 80% pop!)
    // 2027-01-15T18:00:00Z = 2027-01-15 23:30 IST (outside 5..21h)
    let owCalls = 0;
    global.fetch = async (url, opts) => {
      if (String(url).includes('api.openweathermap.org')) {
        owCalls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            city: { timezone: 19800 },
            list: [
              { dt: Math.floor(Date.parse('2027-01-14T20:00:00Z') / 1000), pop: 0.0, main: { temp: 12 } },
              { dt: Math.floor(Date.parse('2027-01-15T00:00:00Z') / 1000), pop: 0.9, main: { temp: 22 } },
              { dt: Math.floor(Date.parse('2027-01-15T12:00:00Z') / 1000), pop: 0.8, main: { temp: 24 } },
              { dt: Math.floor(Date.parse('2027-01-15T18:00:00Z') / 1000), pop: 0.0, main: { temp: 14 } }
            ]
          })
        };
      }
      return origFetch(url, opts);
    };
    process.env.OPENWEATHER_API_KEY = 'valid_openweather_test_key';
    const wLive = await weatherIntegration.fetch();
    assert.strictEqual(wLive.status, 'LIVE');
    assert.strictEqual(wLive.source, 'live');
    const wCached = await weatherIntegration.fetch();
    assert.strictEqual(wCached.source, 'cache');
    assert.strictEqual(owCalls, 1, 'WeatherCache must avoid redundant OpenWeather calls within 30 min');

    const istAssessInWindow = weatherIntegration.getWeatherAssessment('2027-01-15', wCached.data, wCached);
    assert.strictEqual(istAssessInWindow.availableInForecastWindow, true);
    assert.strictEqual(istAssessInWindow.multiplier, 0.65, 'IST darshan window entries (05:30 & 17:30 IST) must yield 0.65x rain multiplier');
    assert.strictEqual(istAssessInWindow.source, 'cache');

    const beyondWindowAssess = weatherIntegration.getWeatherAssessment('2027-01-25', wCached.data, wCached);
    assert.strictEqual(beyondWindowAssess.availableInForecastWindow, false);
    assert.strictEqual(beyondWindowAssess.multiplier, 1.0);
    assert.strictEqual(beyondWindowAssess.source, 'neutral_estimate');
    pass('4. Weather UTC->Asia/Kolkata conversion, 30-min Mongo cache, and 5-day vs neutral estimate distinction verified');

    // ── 5. Slot Occupancy & Historical Check-in Integration in Crowd Prediction ──
    const occDate = '2027-06-08'; // Tuesday with no festival nearby
    const predEmpty = predictCrowdDetails(occDate, [], { bookedSeats: 0, totalCapacity: 3700 });
    const predBusy = predictCrowdDetails(occDate, [], { bookedSeats: 3300, totalCapacity: 3700 }); // 89% occupied
    assert.strictEqual(predEmpty.level, 'green');
    assert.strictEqual(predBusy.level, 'yellow', 'High booking occupancy (89%) must lift normal weekday into yellow tier');
    assert(predBusy.reason.includes('89% slots booked'));
    pass('5. Crowd prediction incorporates booking occupancy and explains reasoning clearly');

    // ── 6. Admin Controls & Dashboard Integration Health ────────────────────
    // Staff must be blocked from manual festival mutation (403)
    const staffMutRes = await fetch(`${baseUrl}/festivals/date`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
      body: JSON.stringify({ date: '2028-03-11', year: 2028, name: 'Test Parv' })
    });
    assert.strictEqual(staffMutRes.status, 403);

    // Admin adds, updates, lists, and deletes a festival date
    const addRes = await fetch(`${baseUrl}/festivals/date`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ date: '2028-03-11', year: 2028, name: 'Initial Parv' })
    });
    assert.strictEqual(addRes.status, 200);

    const updRes = await fetch(`${baseUrl}/festivals/date`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ oldDate: '2028-03-11', date: '2028-03-12', year: 2028, name: 'Updated Parv' })
    });
    assert.strictEqual(updRes.status, 200);

    const listRes = await fetch(`${baseUrl}/festivals?year=2028`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const listData = await listRes.json();
    assert(listData.festivals.some(f => f.date === '2028-03-12' && f.name === 'Updated Parv'));

    const delRes = await fetch(`${baseUrl}/festivals/date`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ date: '2028-03-12', year: 2028 })
    });
    assert.strictEqual(delRes.status, 200);

    const intRes = await fetch(`${baseUrl}/admin/integrations`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(intRes.status, 200);
    const intData = await intRes.json();
    const fHealth = intData.integrations.festivals;
    const wHealth = intData.integrations.weather;
    assert(Array.isArray(fHealth.availableYears) && fHealth.availableYears.includes(2026) && fHealth.availableYears.includes(2027));
    assert(typeof fHealth.totalFestivalDates === 'number' && fHealth.totalFestivalDates > 0);
    assert(fHealth.errorType && fHealth.nextScheduledRefresh);
    assert(wHealth.lastSuccessAt && wHealth.nextScheduledRefresh && wHealth.forecastWindowDays === 5);
    pass('6. Admin manual add/update/remove & full Integration Health telemetry verified');

    // ── 7. Separate Extended-Hours/Capacity Config & Explicit Estimate Labels ──
    await Festival.deleteMany({ year: 2027 });
    invalidateFestivalCache();
    await festivalsIntegration.ensureFestivalsForYears([2027]);

    const slotsJan03Res = await fetch(`${baseUrl}/calendar/slots?date=2027-01-03`);
    const slotsJan03 = await slotsJan03Res.json();
    assert.strictEqual(slotsJan03.isFestival, true);
    assert.strictEqual(slotsJan03.hasExtendedHours, false, 'General Ekadashi keeps standard hours');
    assert.strictEqual(slotsJan03.slots.length, 11, 'Winter normal schedule must keep 11 slots');

    const slotsJanmashtamiRes = await fetch(`${baseUrl}/calendar/slots?date=2027-08-25`);
    const slotsJanmashtami = await slotsJanmashtamiRes.json();
    assert.strictEqual(slotsJanmashtami.isFestival, true);
    assert.strictEqual(slotsJanmashtami.hasExtendedHours, true, 'Mathura Janmashtami must have extended 7AM-2AM schedule');
    assert.strictEqual(slotsJanmashtami.slots.length, 19);

    const forecastRes = await fetch(`${baseUrl}/crowd/forecast`);
    const forecastJson = await forecastRes.json();
    assert.strictEqual(forecastJson.isEstimate, true);
    assert(forecastJson.forecast.every(f => f.isEstimate === true && f.label === 'estimate'));

    const insightsCrowdRes = await fetch(`${baseUrl}/insights/crowd?date_str=2027-08-25`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const insightsCrowd = await insightsCrowdRes.json();
    assert.strictEqual(insightsCrowd.is_estimate, true);
    pass('7. Separately configurable extended hours/capacities & estimate labels verified across endpoints');

    // ── 8. Booking Protection Across Festival Transitions & Admin Override Preservation ──
    const transDate = '2027-06-22'; // Normal future weekday
    const bookNormalRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'Protected Parivar',
        leadPhone: '9876540001',
        accessPin: '4321',
        visitDate: transDate,
        slotId: 'n_slot2',
        members: [{ name: 'Yatri 1' }, { name: 'Yatri 2' }]
      })
    });
    assert.strictEqual(bookNormalRes.status, 201);
    const bookedNormal = await bookNormalRes.json();

    // Admin adds extended festival with special capacity 900 on transDate
    await fetch(`${baseUrl}/festivals/date`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        date: transDate,
        year: 2027,
        name: 'Custom Braj Utsav',
        crowdImpact: 'major',
        extendedHours: true,
        slotCapacity: 900
      })
    });

    // Verify existing normal booking is untouched, preservedLegacySlots surfaces n_slot2, & new slots use 900 cap
    const postTransSlots = await (await fetch(`${baseUrl}/slots?date=${transDate}`)).json();
    assert.strictEqual(postTransSlots.hasExtendedHours, true);
    assert.strictEqual(postTransSlots.configuredCapacity, 900);
    assert(postTransSlots.preservedLegacySlots.some(s => s.slotCode === 'n_slot2' && s.bookedCount === 2));

    // Verify QR lookup & gate entry still succeed for n_slot2 after date became extended festival!
    const famBefore = await Family.findOne({ familyCode: bookedNormal.familyCode }).lean();
    assert.strictEqual(famBefore.bookings[0].status, 'confirmed');
    const gateEntryRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
      body: JSON.stringify({ rawCode: bookedNormal.familyCode, visitDateOverride: transDate })
    });
    assert.strictEqual(gateEntryRes.status, 200);

    // Book a new festival midnight slot, then remove festival date -> confirm f_slot18 booking still cancels & frees seats cleanly
    const bookFestRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'Midnight Protected Parivar',
        leadPhone: '9876540002',
        accessPin: '5678',
        visitDate: transDate,
        slotId: 'f_slot18',
        members: [{ name: 'Raat Yatri 1' }, { name: 'Raat Yatri 2' }, { name: 'Raat Yatri 3' }]
      })
    });
    assert.strictEqual(bookFestRes.status, 201);
    const bookedFest = await bookFestRes.json();

    // Admin removes the custom festival date; re-add an admin override on 2027-06-25 and delete 2027-01-15 to test sync preservation
    await fetch(`${baseUrl}/festivals/date`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ date: transDate, year: 2027 })
    });
    await fetch(`${baseUrl}/festivals/date`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ date: '2027-06-25', year: 2027, name: 'Admin Special Parv', crowdImpact: 'major', extendedHours: true })
    });
    await fetch(`${baseUrl}/festivals/date`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ date: '2027-01-15', year: 2027 })
    });

    // External API sync runs and omits Admin's 2027-06-25 while returning deleted 2027-01-15
    global.fetch = async (url, opts) => {
      if (String(url).includes('shubh.live') && String(url).includes('year=2027')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            festivals: [
              { date: '2027-01-15', name: 'Makar Sankranti' },
              { date: '2027-08-25', name: 'Janmashtami' }
            ]
          })
        };
      }
      return origFetch(url, opts);
    };
    process.env.FESTIVAL_EXTERNAL_SYNC = 'true';
    process.env.FESTIVAL_API_KEY = 'valid_test_key_merge';
    festivalsIntegration.resetIntegrationState();
    const synced2027 = await festivalsIntegration.syncFestivals({ year: 2027, force: true });
    assert(synced2027.dates.includes('2027-06-25'), 'Admin-added date must survive external API sync');
    assert(!synced2027.dates.includes('2027-01-15'), 'Admin-removed date must not be resurrected by external API sync');

    // Cancel protected f_slot18 booking via owner PIN token after festival removal & confirm seat count releases to 0
    const pinVerify = await (await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: bookedFest.familyCode, accessPin: '5678' })
    })).json();
    const cancelFestRes = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pinVerify.token}` },
      body: JSON.stringify({ familyCode: bookedFest.familyCode, bookingId: bookedFest.bookingId })
    });
    assert.strictEqual(cancelFestRes.status, 200);
    const fSlotAfterCancel = await Slot.findOne({ date: transDate, slotCode: 'f_slot18' }).lean();
    assert.strictEqual(fSlotAfterCancel.bookedCount, 0, 'Cancelled midnight booking must restore capacity after festival toggle');
    pass('8. Existing confirmed bookings & Admin festival overrides preserved cleanly across transitions & API syncs');

    // ── 9. End-to-end Midnight Policy Checks Across 11:59 PM..2:00 AM IST ─────
    await Festival.deleteMany({ year: 2026 });
    invalidateFestivalCache();
    await festivalsIntegration.ensureFestivalsForYears([2026]);

    const midFamCode = 'MIDNT9';
    const midBookingId = 'bk_midnight_test';
    const serviceDate = '2026-11-20';
    await Family.create({
      familyCode: midFamCode,
      familyName: 'Midnights Parivar',
      leadPhone: '9876540099',
      accessPin: '1234',
      members: [{ name: 'Devotee Midnight' }],
      bookings: [{ bookingId: midBookingId, visitDate: serviceDate, slotId: 'f_slot18', channel: 'online', status: 'confirmed', checkStatus: null }],
      source: 'web'
    });

    // Mock clock to 00:30 AM IST on 2026-11-21 -> staff lookup & entry without visitDateOverride must resolve previous service date 2026-11-20
    const RealDate = Date;
    const fakeNowMs = RealDate.parse('2026-11-21T00:30:00+05:30');
    global.Date = class extends RealDate {
      constructor(...args) {
        if (args.length === 0) return new RealDate(fakeNowMs);
        return new RealDate(...args);
      }
      static now() { return fakeNowMs; }
      static parse(s) { return RealDate.parse(s); }
      static UTC(...a) { return RealDate.UTC(...a); }
    };
    try {
      const mockRes = () => {
        const r = { _status: 200, _body: null };
        r.status = c => { r._status = c; return r; };
        r.json = b => { r._body = b; return r; };
        return r;
      };
      // Gate lookup without visitDateOverride at 00:30 AM IST finds active 12AM slot from previous festival day!
      const lRes = mockRes();
      await lookupFamilyPass({ body: { rawCode: midFamCode }, user: { role: 'staff' } }, lRes);
      assert.strictEqual(lRes._status, 200, 'Post-midnight raw lookup must locate active previous festival service date pass');
      assert.strictEqual(lRes._body.targetDate, serviceDate);
      assert.strictEqual(lRes._body.bookings[0].slotLifecycle.phase, 'active');

      // Online advance booking for 12 AM - 1 AM (already started at 00:30) is rejected, while 1 AM - 2 AM (f_slot19) succeeds!
      const bCutoffRes = mockRes();
      await createBooking({
        body: {
          familyName: 'Late Online Parivar',
          leadPhone: '9876540088',
          accessPin: '4829',
          visitDate: serviceDate,
          slotId: 'f_slot18',
          members: [{ name: 'Late Online' }]
        }
      }, bCutoffRes);
      assert.strictEqual(bCutoffRes._status, 400, 'Online advance booking for already-started 12 AM slot must reject at 00:30 AM');

      const bNextHourRes = mockRes();
      await createBooking({
        body: {
          familyName: 'OneAM Online Parivar',
          leadPhone: '9876540089',
          accessPin: '4829',
          visitDate: serviceDate,
          slotId: 'f_slot19',
          members: [{ name: 'OneAM Online' }]
        }
      }, bNextHourRes);
      assert.strictEqual(bNextHourRes._status, 201, 'Online advance booking for upcoming 1 AM slot must succeed at 00:30 AM IST');

      // Counter walk-in for currently active 12 AM slot (f_slot18) succeeds at 00:30 AM IST!
      const cActiveRes = mockRes();
      await bookAtCounter({
        headers: {},
        body: {
          familyName: 'Counter Midnight Walkin',
          visitDate: serviceDate,
          slotId: 'f_slot18',
          memberCount: 2
        }
      }, cActiveRes);
      assert.strictEqual(cActiveRes._status, 201, 'Counter walk-in must allow active midnight slot at 00:30 AM IST');
    } finally {
      global.Date = RealDate;
    }
    pass('9. Midnight gate lookup, online cutoff vs active counter walk-in at 00:30 AM IST verified');

    // ── 10. Multi-festival Merge, Admin Approval, & Restart Persistence ──────
    // Same-date merge preserves multiple names and highest impact
    const mergedItem = mathuraPanchangEngine.mergeSameDateItems(
      { date: '2029-11-05', name: 'Observance Vrat', festivalNames: ['Observance Vrat'], crowdImpact: 'observance', extendedHours: false, slotCapacity: null },
      { date: '2029-11-05', name: 'Diwali / Deepawali', festivalNames: ['Diwali / Deepawali'], crowdImpact: 'major', extendedHours: true, slotCapacity: 784 }
    );
    assert.strictEqual(mergedItem.crowdImpact, 'major');
    assert.strictEqual(mergedItem.extendedHours, true);
    assert.strictEqual(mergedItem.festivalNames.length, 2);

    // Prepare 2029 cleanly: verify unapproved calculated 2029-04-23 Ram Navami CANNOT alter operational hours/capacity BEFORE Admin approval!
    delete process.env.FESTIVAL_EXTERNAL_SYNC;
    delete process.env.FESTIVAL_API_KEY;
    festivalsIntegration.resetIntegrationState();
    await Festival.deleteMany({ year: 2029 });
    invalidateFestivalCache();

    const preApproveSlotsRes = await fetch(`${baseUrl}/calendar/slots?date=2029-04-23`);
    const preApproveSlots = await preApproveSlotsRes.json();
    assert.strictEqual(preApproveSlots.isFestival, true, '2029-04-23 calendar identifies Ram Navami prediction');
    assert.strictEqual(preApproveSlots.hasExtendedHours, false, 'Unapproved calculated festival MUST NOT silently alter booking hours');
    assert.strictEqual(preApproveSlots.configuredCapacity, 370, 'Unapproved calculated festival MUST keep default slot capacity');

    await fetch(`${baseUrl}/festivals?year=2029`, { headers: { Authorization: `Bearer ${adminToken}` } });
    const approveRes = await fetch(`${baseUrl}/festivals/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ year: 2029, approveAll: true })
    });
    assert.strictEqual(approveRes.status, 200);
    const approved2029 = (await approveRes.json()).result;
    assert.strictEqual(approved2029.reviewRequiredCount, 0, 'All 2029 pending review flags must clear after Admin approval');
    assert.strictEqual(approved2029.status, 'PARTIAL COVERAGE', 'Admin-approved + calculated 2029 entries truthfully reflect PARTIAL COVERAGE');

    const postApproveSlotsRes = await fetch(`${baseUrl}/calendar/slots?date=2029-04-23`);
    const postApproveSlots = await postApproveSlotsRes.json();
    assert.strictEqual(postApproveSlots.hasExtendedHours, true, 'Approved 2029-04-23 Ram Navami activates extended 7AM-2AM schedule');
    assert.strictEqual(postApproveSlots.configuredCapacity, 784, 'Approved 2029-04-23 Ram Navami activates 784 slot capacity');

    // Restart simulation: reset in-memory state/caches and verify Mongo persistence + invalid key diagnostic warning
    invalidateFestivalCache();
    delete process.env.FESTIVAL_API_KEY;
    festivalsIntegration.resetIntegrationState();
    const afterRestartInt = await (await fetch(`${baseUrl}/admin/integrations`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json();
    assert.strictEqual(afterRestartInt.integrations.festivals.externalSyncEnabled, false);
    assert.strictEqual(afterRestartInt.integrations.festivals.externalApiStatus, 'DISABLED');
    assert(afterRestartInt.integrations.festivals.calculationSource.includes('panchangam-js'));
    assert(afterRestartInt.integrations.festivals.availableYears.includes(2029));

    // Re-sync with disabled external sync must preserve Admin approvals
    const resync2029 = await festivalsIntegration.syncFestivals({ year: 2029, force: true });
    assert.strictEqual(resync2029.status, 'PARTIAL COVERAGE');
    assert.strictEqual(resync2029.reviewRequiredCount, 0);
    pass('10. Multi-festival date merging, Admin approval workflow & restart DB persistence verified');

    // ── 11. Concurrent Calendar & Slot Requests Without Race Conditions ────
    await Festival.deleteMany({ year: { $in: [2028, 2029, 2030] } });
    invalidateFestivalCache();
    const concurrentCalls = [
      fetch(`${baseUrl}/calendar/month?year=2028&month=8`),
      fetch(`${baseUrl}/calendar/month?year=2028&month=10`),
      fetch(`${baseUrl}/calendar/month?year=2029&month=3`),
      fetch(`${baseUrl}/calendar/month?year=2030&month=1`),
      fetch(`${baseUrl}/calendar/slots?date=2028-08-13`),
      fetch(`${baseUrl}/calendar/slots?date=2029-03-26`),
      fetch(`${baseUrl}/crowd/forecast`),
      fetch(`${baseUrl}/calendar/month?year=2028&month=8`),
      fetch(`${baseUrl}/calendar/month?year=2029&month=3`),
      fetch(`${baseUrl}/calendar/month?year=2045&month=1`)
    ];
    const concurrentResponses = await Promise.all(concurrentCalls);
    assert(concurrentResponses.every(r => r.status === 200), 'All concurrent calendar/slot/forecast requests must return HTTP 200');
    pass('11. Concurrent multi-year calendar & slot requests completed cleanly (10/10 HTTP 200)');

    // ── 12. AI Assistant Festival Grounded Response Without FESTIVAL_API_KEY ──
    const chatFestRes = await fetch(`${baseUrl}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'next festival kab hai?' })
    });
    assert.strictEqual(chatFestRes.status, 200);
    const chatFestJson = await chatFestRes.json();
    assert(chatFestJson.reply && /202\d-\d{2}-\d{2}/.test(chatFestJson.reply), 'AI assistant must answer next festival offline cleanly');
    const chat2028Res = await fetch(`${baseUrl}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '2028-08-13 ko kya festival hai aur slots batao' })
    });
    assert.strictEqual(chat2028Res.status, 200);
    const chat2028Json = await chat2028Res.json();
    assert(chat2028Json.reply && chat2028Json.reply.includes('Janmashtami'), 'AI assistant must report 2028-08-13 Janmashtami offline');
    pass('12. AI assistant grounded festival responses verified offline (upcoming + 2028-08-13 Janmashtami)');

    console.log(`\n════════════════════════════════════════════════════════════`);
    console.log(`   FESTIVAL, WEATHER & CALENDAR SUITE PASSED (${passed}/12)`);
    console.log(`════════════════════════════════════════════════════════════\n`);
  } finally {
    global.fetch = origFetch;
    if (prevFestKey !== undefined) process.env.FESTIVAL_API_KEY = prevFestKey; else delete process.env.FESTIVAL_API_KEY;
    if (prevExtSync !== undefined) process.env.FESTIVAL_EXTERNAL_SYNC = prevExtSync; else delete process.env.FESTIVAL_EXTERNAL_SYNC;
    if (prevOwKey !== undefined) process.env.OPENWEATHER_API_KEY = prevOwKey; else delete process.env.OPENWEATHER_API_KEY;
    await User.deleteMany({ username: /^test_fw_/ }).catch(() => {});
    server.close();
    await disconnectDB();
  }
}

run().catch(err => {
  console.error('❌ Festival/Weather/Calendar test failed:', err);
  process.exit(1);
});
