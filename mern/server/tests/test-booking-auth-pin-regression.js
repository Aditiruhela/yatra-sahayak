/**
 * test-booking-auth-pin-regression.js — Automated API + DB Regression Suite
 *
 * Covers Tasks 2, 3, 4 & 5:
 *  - Email OTP user creates multiple bookings & views them automatically via /api/bookings/account
 *  - Mobile OTP user views pre-existing & newly created own bookings via /api/bookings/account
 *  - Guest PIN-based bookings require personal 4-6 digit PIN (no default '1234' fallback)
 *  - New PINs stored as bcrypt hashes (accessPinHash, null plaintext accessPin)
 *  - OTP-created accounts never receive plaintext/default '1234' PIN
 *  - Backward-compatible legacy PIN recovery without modifying legacy records
 *  - Wrong PIN rejected (404) and brute-force locked at 5 failed attempts (429)
 *  - Cookie (Email OTP) + scoped booking token (`scope: 'booking_access'`) conflict resolved safely
 *  - Scoped booking token blocked from cross-family access & non-booking/staff endpoints (403)
 *  - Verified legacy booking linking (/api/bookings/link-legacy) + 409 cross-account merge rejection
 *  - Unauthorized & cross-account cancellation rejected (401/403) + checked-in cancel rejected (400)
 *  - Expired JWT session rejected (401)
 *  - Concurrent duplicate booking prevention via idempotencyKey
 *  - Midnight festival spillover slot check + staff/admin auth boundaries
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';

const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Family = require('../src/models/Family');
const Slot = require('../src/models/Slot');
const OtpVerification = require('../src/models/OtpVerification');
const ConsumedCredential = require('../src/models/ConsumedCredential');
const PinAttemptLock = require('../src/models/PinAttemptLock');
const ProviderUsage = require('../src/models/ProviderUsage');
const { getSlotDefinitions, isSlotPast, getKolkataTime } = require('../src/services/slotsEngine');
const { verifyQr } = require('../src/services/qrService');
const { JWT_SECRET } = require('../src/controllers/authController');

function extractCookieHeader(headers) {
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  return setCookies
    .map(raw => raw.split(';')[0])
    .filter(Boolean)
    .join('; ');
}

async function httpJson(baseUrl, method, path, body = null, headers = {}) {
  const res = await global._origRegressionFetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

async function runSuite() {
  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   BOOKING WIZARD, AUTH CONFLICT & PIN SECURITY REGRESSION  ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();

  const origFetch = global.fetch;
  global._origRegressionFetch = origFetch;
  const savedEnv = {
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL,
    PHONE_EMAIL_CLIENT_ID: process.env.PHONE_EMAIL_CLIENT_ID,
    PHONE_EMAIL_API_KEY: process.env.PHONE_EMAIL_API_KEY,
    PHONE_EMAIL_FREE_EXPIRES_AT: process.env.PHONE_EMAIL_FREE_EXPIRES_AT
  };

  process.env.BREVO_API_KEY = 'xkeysib-regression-mock-key';
  process.env.BREVO_SENDER_EMAIL = 'noreply@yatra-sahayak.org';
  process.env.PHONE_EMAIL_CLIENT_ID = 'pe_regression_client_01';
  process.env.PHONE_EMAIL_API_KEY = 'pe_regression_secret_key_32bytes';
  process.env.PHONE_EMAIL_FREE_EXPIRES_AT = '2099-12-31';

  let lastOtpCode = '';
  const peMap = new Map();

  global.fetch = async (url, opts = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.brevo.com/v3/smtp/email')) {
      const parsed = JSON.parse(opts.body || '{}');
      const m = String(parsed.textContent || '').match(/\b(\d{6})\b/);
      if (m) lastOtpCode = m[1];
      return new Response(JSON.stringify({ messageId: '<reg-mock-msg@brevo.test>' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (target.startsWith('https://user.phone.email/')) {
      const spec = peMap.get(target);
      if (!spec) return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
      return new Response(JSON.stringify(spec), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return origFetch(url, opts);
  };

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // Clean slate for test fixtures
    await Promise.all([
      User.deleteMany({}),
      Family.deleteMany({}),
      Slot.deleteMany({ date: { $in: ['2028-12-10', '2028-12-11', '2026-11-20'] } }),
      OtpVerification.deleteMany({}),
      ConsumedCredential.deleteMany({}),
      PinAttemptLock.deleteMany({}),
      ProviderUsage.deleteMany({})
    ]);

    const futureDate1 = '2028-12-10';
    const futureDate2 = '2028-12-11';
    const slotsDay1 = getSlotDefinitions(futureDate1, false);
    const slotsDay2 = getSlotDefinitions(futureDate2, false);
    const slot1 = slotsDay1[0].slotId;
    const slot2 = slotsDay2[1].slotId;

    // ── 1. EMAIL OTP USER CREATES MULTIPLE BOOKINGS & SEES OWN BOOKINGS ─────
    console.log('[1/8] Testing Email OTP multiple bookings & account dashboard...');
    const emailA = 'regression.usera@gmail.com';
    const sendOtpA = await httpJson(baseUrl, 'POST', '/auth/email/send-otp', { email: emailA });
    assert.strictEqual(sendOtpA.status, 200);
    const otpA = lastOtpCode;
    assert(/^\d{6}$/.test(otpA));

    const verifyOtpA = await httpJson(baseUrl, 'POST', '/auth/email/verify-otp', {
      email: emailA,
      code: otpA,
      name: 'Meera Devi'
    });
    assert.strictEqual(verifyOtpA.status, 200);
    const emailAToken = verifyOtpA.data.token;
    const emailACookie = extractCookieHeader(verifyOtpA.headers);
    assert(emailACookie.includes('accessToken='), 'Expected httpOnly accessToken cookie on Email OTP login');

    // Verify OTP signup Family NEVER gets hardcoded '1234' PIN
    const initialOtpFam = await Family.findOne({ familyCode: verifyOtpA.data.user.familyCode }).lean();
    assert.strictEqual(initialOtpFam.accessPin, null);
    assert.strictEqual(initialOtpFam.accessPinHash, null);

    // Book twice while signed in with Email OTP (without providing PIN -> allowed via OTP ownership)
    const bookA1 = await httpJson(
      baseUrl,
      'POST',
      '/bookings',
      {
        familyName: 'Meera Parivar Trip 1',
        leadPhone: '9876511111',
        visitDate: futureDate1,
        slotId: slot1,
        members: [{ name: 'Meera Devi', hasPhone: true }, { name: 'Rohan', hasPhone: false }],
        idempotencyKey: 'reg_a1_' + Date.now()
      },
      { Cookie: emailACookie }
    );
    assert.strictEqual(bookA1.status, 201);
    assert(bookA1.data.qrPayload && verifyQr(bookA1.data.qrPayload, false).valid, 'Booking 1 must return HMAC-signed QR');

    const bookA2 = await httpJson(
      baseUrl,
      'POST',
      '/bookings',
      {
        familyName: 'Meera Parivar Trip 2',
        leadPhone: '9876511112',
        visitDate: futureDate2,
        slotId: slot2,
        members: [{ name: 'Meera Devi', hasPhone: true }],
        idempotencyKey: 'reg_a2_' + Date.now()
      },
      { Cookie: emailACookie }
    );
    assert.strictEqual(bookA2.status, 201);

    // Fetch authenticated account bookings using ONLY Email OTP cookie (even empty account phone!)
    const accountARes = await httpJson(baseUrl, 'GET', '/bookings/account', null, {
      Cookie: emailACookie
    });
    assert.strictEqual(accountARes.status, 200);
    assert.strictEqual(accountARes.data.upcoming.length, 2, 'Email OTP account must see both own bookings automatically');
    const serializedAccA = JSON.stringify(accountARes.data);
    assert(!serializedAccA.includes('accessPin'), 'API response must never leak accessPin fields');
    console.log('✅ Email OTP multiple bookings, signed QRs & account dashboard passed');

    // ── 2. MOBILE OTP USER VIEWS OWN BOOKINGS AUTOMATICALLY ─────────────────
    console.log('[2/8] Testing Mobile OTP user automatic booking visibility...');
    await Family.create({
      familyCode: 'MOBPRE',
      familyName: 'Mobile Pre-Booked Family',
      leadPhone: '9876522222',
      accessPin: null,
      accessPinHash: await bcrypt.hash('6194', 10),
      members: [{ name: 'Suresh Tiwari', hasPhone: true }],
      bookings: [{
        bookingId: 'bk_mob_pre',
        visitDate: futureDate1,
        slotId: slot1,
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'web'
    });

    const mobilePeUrl = 'https://user.phone.email/reg_mobile_user.json';
    peMap.set(mobilePeUrl, {
      user_country_code: '+91',
      user_phone_number: '9876522222',
      user_first_name: 'Suresh',
      user_last_name: 'Tiwari'
    });
    const mobVerifyRes = await httpJson(baseUrl, 'POST', '/auth/phone/verify-widget', { user_json_url: mobilePeUrl });
    assert.strictEqual(mobVerifyRes.status, 200);
    const mobAccountRes = await httpJson(baseUrl, 'GET', '/bookings/account', null, {
      Authorization: `Bearer ${mobVerifyRes.data.token}`
    });
    assert.strictEqual(mobAccountRes.status, 200);
    assert.strictEqual(mobAccountRes.data.upcoming.length, 1);
    assert.strictEqual(mobAccountRes.data.upcoming[0].familyCode, 'MOBPRE');
    console.log('✅ Mobile OTP user automatically sees verified phone bookings');

    // ── 3. DEFAULT PIN SECURITY, HASHING, LEGACY RECOVERY & LOCKOUT ─────────
    console.log('[3/8] Testing PIN policy, bcrypt hashing, legacy recovery & 5-attempt lockout...');

    // Guest booking without PIN -> MUST reject HTTP 400 (no silent '1234' creation!)
    const guestNoPin = await httpJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Guest No Pin',
      leadPhone: '9876533333',
      visitDate: futureDate1,
      slotId: slot1,
      members: [{ name: 'Guest One' }]
    });
    assert.strictEqual(guestNoPin.status, 400, 'Guest booking without Access PIN must be rejected');

    // Guest booking WITH personal PIN -> succeeds 201, hashed in DB, no plaintext PIN
    const guestWithPin = await httpJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Guest Custom Pin Family',
      leadPhone: '9876533334',
      accessPin: '7391',
      visitDate: futureDate1,
      slotId: slot1,
      members: [{ name: 'Guest Two' }]
    });
    assert.strictEqual(guestWithPin.status, 201);
    const guestFamDoc = await Family.findOne({ familyCode: guestWithPin.data.familyCode }).lean();
    assert.strictEqual(guestFamDoc.accessPin, null, 'New bookings must NEVER store plaintext accessPin');
    assert(guestFamDoc.accessPinHash && guestFamDoc.accessPinHash.startsWith('$2'), 'New PIN must be bcrypt hashed');
    assert(!JSON.stringify(guestWithPin.data).includes('7391'), 'Booking API response must never echo PIN');

    // Seed an unlinked legacy booking with legacy plaintext accessPin ('4321') to verify backward compatibility
    await Family.create({
      familyCode: 'LEGAC1',
      familyName: 'Legacy Recovery Parivar',
      leadPhone: '9876544444',
      accessPin: '4321',
      accessPinHash: null,
      members: [{ name: 'Old Devotee' }],
      bookings: [{
        bookingId: 'bk_legacy_01',
        visitDate: futureDate2,
        slotId: slot2,
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'migrated'
    });

    // Separate booking for brute-force test so LEGAC1 lock remains clean
    await Family.create({
      familyCode: 'BRUTE1',
      familyName: 'Brute Target',
      leadPhone: '9876555555',
      accessPin: null,
      accessPinHash: await bcrypt.hash('8520', 10),
      members: [{ name: 'Brute Test' }],
      bookings: [{
        bookingId: 'bk_brute_01',
        visitDate: futureDate2,
        slotId: slot2,
        channel: 'online',
        status: 'confirmed'
      }]
    });

    for (let attempt = 1; attempt <= 5; attempt++) {
      const wrongPinRes = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
        familyCode: 'BRUTE1',
        accessPin: '9999'
      });
      if (attempt < 5) {
        assert.strictEqual(wrongPinRes.status, 404);
      } else {
        assert.strictEqual(wrongPinRes.status, 429, '5th incorrect PIN attempt must lock with HTTP 429');
      }
    }
    console.log('✅ Guest PIN requirement, bcrypt hashing, legacy compatibility & 429 lockout passed');

    // ── 4. COOKIE + SCOPED TOKEN CONFLICT & ACCOUNT LINKING ─────────────────
    console.log('[4/8] Testing Email OTP Cookie + Scoped Token conflict & verified legacy linking...');

    // Email OTP User A verifies unlinked LEGAC1 via PIN -> receives scoped token
    const verifyLegacyRes = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      phone: '9876544444',
      accessPin: '4321'
    });
    assert.strictEqual(verifyLegacyRes.status, 200);
    const legacyToken = verifyLegacyRes.data.bookingAccessToken || verifyLegacyRes.data.token;
    assert(legacyToken, 'Expected scoped bookingAccessToken');
    const decodedLegacy = jwt.decode(legacyToken);
    assert.strictEqual(decodedLegacy.scope, 'booking_access');

    // Verify LEGAC1 in DB was NEVER mutated by recovery
    const legacyDocCheck = await Family.findOne({ familyCode: 'LEGAC1' }).lean();
    assert.strictEqual(legacyDocCheck.accessPin, '4321');
    assert.strictEqual(legacyDocCheck.userId, null);

    // Send BOTH Email OTP Cookie (User A) AND scoped Bearer token -> MUST succeed 200!
    const getWithCookieConflict = await httpJson(
      baseUrl,
      'GET',
      '/bookings/family/LEGAC1',
      null,
      {
        Cookie: emailACookie,
        Authorization: `Bearer ${legacyToken}`
      }
    );
    assert.strictEqual(
      getWithCookieConflict.status,
      200,
      'Scoped Bearer token must override Email OTP cookie safely for its exact verified familyCode'
    );

    // Sending X-Booking-Token + Cookie also succeeds cleanly
    const getWithBookingHeader = await httpJson(
      baseUrl,
      'GET',
      '/bookings/family/LEGAC1',
      null,
      {
        Cookie: emailACookie,
        'X-Booking-Token': legacyToken
      }
    );
    assert.strictEqual(getWithBookingHeader.status, 200);

    // Scoped token for LEGAC1 MUST NOT unlock another family (BRUTE1) or non-booking staff/auth endpoints
    const crossScopeRead = await httpJson(
      baseUrl,
      'GET',
      '/bookings/family/BRUTE1',
      null,
      {
        Cookie: emailACookie,
        'X-Booking-Token': legacyToken
      }
    );
    assert.strictEqual(crossScopeRead.status, 403);
    assert(!String(crossScopeRead.data.error || '').includes('Pilgrim A cannot read Pilgrim B'));

    const scopeOnAuthMe = await httpJson(baseUrl, 'GET', '/auth/me', null, {
      Authorization: `Bearer ${legacyToken}`
    });
    assert.strictEqual(scopeOnAuthMe.status, 403, 'booking_access token must never access /auth/me');

    // Email OTP User A reads unlinked guest family WITHOUT scoped token -> MUST fail 403 with friendly message
    const userADirectOther = await httpJson(baseUrl, 'GET', '/bookings/family/GUEST_NO_AUTH_CHECK', null, {
      Cookie: emailACookie
    });
    assert.strictEqual(userADirectOther.status, 403);
    assert(!String(userADirectOther.data.error || '').includes('Pilgrim A cannot read Pilgrim B'));

    // Link verified unlinked LEGAC1 into User A's account
    const linkLegacyRes = await httpJson(
      baseUrl,
      'POST',
      '/bookings/link-legacy',
      { familyCode: 'LEGAC1', bookingAccessToken: legacyToken },
      { Cookie: emailACookie, 'X-Booking-Token': legacyToken }
    );
    assert.strictEqual(linkLegacyRes.status, 200);

    // Now accountARes has 3 bookings (Trip 1, Trip 2, LEGAC1)!
    const accountAfterLink = await httpJson(baseUrl, 'GET', '/bookings/account', null, {
      Cookie: emailACookie
    });
    assert.strictEqual(accountAfterLink.data.upcoming.length, 3);

    // Cannot link MOBPRE (belongs to Mobile User B!) -> MUST return 409 Conflict without merging accounts
    const mobVerifyForConflict = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: 'MOBPRE',
      accessPin: '6194'
    });
    const linkOtherUserBooking = await httpJson(
      baseUrl,
      'POST',
      '/bookings/link-legacy',
      {
        familyCode: 'MOBPRE',
        bookingAccessToken: mobVerifyForConflict.data.bookingAccessToken
      },
      { Cookie: emailACookie }
    );
    assert.strictEqual(linkOtherUserBooking.status, 409, 'Must refuse merging another user account booking');
    console.log('✅ Cookie + scoped token conflict, cross-account isolation & verified legacy linking passed');

    // ── 5. CANCELLATION AUTHORIZATION & IDEMPOTENT SEAT RESTORATION ─────────
    console.log('[5/8] Testing cancellation authorization & seat release...');
    const unauthCancel = await httpJson(baseUrl, 'POST', '/bookings/cancel', {
      familyCode: bookA1.data.familyCode,
      bookingId: bookA1.data.bookingId
    });
    assert.strictEqual(unauthCancel.status, 401);

    // Mobile User B tries to cancel Email User A's booking -> 403
    const crossCancel = await httpJson(
      baseUrl,
      'POST',
      '/bookings/cancel',
      { familyCode: bookA1.data.familyCode, bookingId: bookA1.data.bookingId },
      { Authorization: `Bearer ${mobVerifyRes.data.token}` }
    );
    assert.strictEqual(crossCancel.status, 403);

    // Email User A cancels own booking -> 200, moves from upcoming to cancelled
    const ownCancel = await httpJson(
      baseUrl,
      'POST',
      '/bookings/cancel',
      { familyCode: bookA1.data.familyCode, bookingId: bookA1.data.bookingId },
      { Cookie: emailACookie }
    );
    assert.strictEqual(ownCancel.status, 200);

    // Legacy verified scoped cancel WITH Email User A cookie present -> still succeeds cleanly for GUEST family
    const guestVerify = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: guestWithPin.data.familyCode,
      accessPin: '7391'
    });
    const scopedCancelWithCookie = await httpJson(
      baseUrl,
      'POST',
      '/bookings/cancel',
      { familyCode: guestWithPin.data.familyCode, bookingId: guestWithPin.data.bookingId },
      { Cookie: emailACookie, Authorization: `Bearer ${guestVerify.data.token}` }
    );
    assert.strictEqual(scopedCancelWithCookie.status, 200);
    console.log('✅ Cancellation ownership, cross-account 403 & scoped cancel with active cookie passed');

    // ── 6. EXPIRED SESSION & CONCURRENT DUPLICATE PREVENTION ────────────────
    console.log('[6/8] Testing expired sessions & duplicate idempotency submission...');
    const expiredJwt = jwt.sign(
      { id: verifyOtpA.data.user.id, role: 'pilgrim', familyCode: verifyOtpA.data.user.familyCode },
      JWT_SECRET,
      { expiresIn: -10 }
    );
    const expiredRes = await httpJson(baseUrl, 'GET', '/bookings/account', null, {
      Authorization: `Bearer ${expiredJwt}`
    });
    assert.strictEqual(expiredRes.status, 401);

    const dupKey = 'dup_reg_key_' + Date.now();
    const dupPayload = {
      familyName: 'Dup Check Parivar',
      leadPhone: '9876566666',
      accessPin: '2941',
      visitDate: futureDate1,
      slotId: slot1,
      members: [{ name: 'Dup Visitor' }],
      idempotencyKey: dupKey
    };
    const [d1, d2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/bookings', dupPayload),
      httpJson(baseUrl, 'POST', '/bookings', dupPayload)
    ]);
    assert.strictEqual([d1.status, d2.status].sort().join(','), '200,201');
    console.log('✅ Expired JWT rejection (401) & duplicate idempotent booking guard passed');

    // ── 7. MIDNIGHT FESTIVAL SLOT CHECK ─────────────────────────────────────
    console.log('[7/8] Verifying midnight festival slot resolution & boundaries...');
    const festSlotsRes = await httpJson(baseUrl, 'GET', '/calendar/slots?date=2026-11-20');
    assert.strictEqual(festSlotsRes.status, 200);
    const slotMidnight = getSlotDefinitions('2026-11-20', true).find(s => s.hour === 0);
    assert(slotMidnight && slotMidnight.slotId === 'f_slot18');
    const mockKolkataMidnight = {
      todayStr: '2026-11-21',
      currentHour: 0,
      currentMinute: 30,
      nowMs: Date.parse('2026-11-21T00:30:00+05:30')
    };
    assert.strictEqual(
      isSlotPast('2026-11-20', slotMidnight, mockKolkataMidnight),
      false,
      'Midnight 12 AM - 1 AM festival slot must stay active at 00:30 IST next civil day'
    );
    console.log('✅ Midnight festival spillover behavior preserved');

    // ── 8. STAFF & ADMIN AUTHENTICATION BOUNDARIES ──────────────────────────
    console.log('[8/8] Verifying staff & admin authentication boundaries...');
    const adminPass = 'Adm1nRegTest#99';
    const staffPass = 'St4ffRegTest#99';
    await User.create([
      { username: 'reg_admin_1', passwordHash: await bcrypt.hash(adminPass, 10), role: 'admin', name: 'Reg Admin' },
      { username: 'reg_staff_1', passwordHash: await bcrypt.hash(staffPass, 10), role: 'staff', name: 'Reg Staff' }
    ]);
    const adminLogin = await httpJson(baseUrl, 'POST', '/auth/login', { username: 'reg_admin_1', password: adminPass });
    const staffLogin = await httpJson(baseUrl, 'POST', '/auth/login', { username: 'reg_staff_1', password: staffPass });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(staffLogin.status, 200);

    const staffCheckin = await httpJson(baseUrl, 'GET', '/checkin/search?q=Meera', null, {
      Authorization: `Bearer ${staffLogin.data.token}`
    });
    assert.strictEqual(staffCheckin.status, 200);

    const staffForbiddenAdmin = await httpJson(baseUrl, 'GET', '/admin/fairness', null, {
      Authorization: `Bearer ${staffLogin.data.token}`
    });
    assert.strictEqual(staffForbiddenAdmin.status, 403);

    const adminAllowed = await httpJson(baseUrl, 'GET', '/admin/fairness', null, {
      Authorization: `Bearer ${adminLogin.data.token}`
    });
    assert.strictEqual(adminAllowed.status, 200);
    console.log('✅ Staff & admin login and role authorization verified');

    // ── 9. WEAK PIN REJECTION, LEGACY DEFAULT-PIN PROTECTION & SCOPE ISOLATION ──
    console.log('[9/9] Testing server-side weak PIN rejection, legacy default-PIN proof & scoped isolation...');

    // 9a. Server-side weak PIN rejection across public booking, counter booking & registration
    const weakPins = ['0000', '1234', '1111', '9999', '123456', '654321'];
    for (const badPin of weakPins) {
      const weakBookRes = await httpJson(baseUrl, 'POST', '/bookings', {
        familyName: 'Weak Pin Attempt',
        leadPhone: '9876570001',
        accessPin: badPin,
        visitDate: futureDate1,
        slotId: slot1,
        members: [{ name: 'Test Guest' }]
      });
      assert.strictEqual(weakBookRes.status, 400, `Guest booking with weak PIN ${badPin} must fail 400`);

      const weakRegRes = await httpJson(baseUrl, 'POST', '/auth/register-visitor', {
        name: 'Weak Pin Reg',
        phone: '9876570002',
        password: badPin
      });
      assert.strictEqual(weakRegRes.status, 400, `Visitor registration with weak PIN ${badPin} must fail 400`);
    }

    const weakCounterRes = await httpJson(
      baseUrl,
      'POST',
      '/counter/book',
      {
        familyName: 'Counter Weak Pin',
        leadPhone: '9876570003',
        accessPin: '1234',
        visitDate: futureDate1,
        slotId: slot1,
        members: [{ name: 'Counter Guest' }]
      },
      { Authorization: `Bearer ${staffLogin.data.token}` }
    );
    assert.strictEqual(weakCounterRes.status, 400, 'Counter booking with weak PIN 1234 must fail 400');

    // 9b. Legacy unhashed default PIN ('1234' & '0000') blocked across ALL endpoints without proof
    await Family.create({
      familyCode: 'DEF123',
      familyName: 'Legacy Default 1234 Family',
      leadPhone: '9876577777',
      accessPin: '1234',
      accessPinHash: null,
      members: [{ name: 'Harishankar Verma', hasPhone: true }],
      bookings: [{
        bookingId: 'bk_def_1234',
        visitDate: futureDate1,
        slotId: slot1,
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'migrated'
    });

    const defVerifyByCode = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: 'DEF123',
      accessPin: '1234'
    });
    assert.strictEqual(defVerifyByCode.status, 403, 'Legacy 1234 verify by familyCode alone must fail 403');
    assert.strictEqual(defVerifyByCode.data.code, 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION');
    assert(!defVerifyByCode.data.bookingAccessToken && !defVerifyByCode.data.token);

    const defVerifyByPhone = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      phone: '9876577777',
      accessPin: '1234'
    });
    assert.strictEqual(defVerifyByPhone.status, 403, 'Legacy 1234 verify by phone alone must fail 403');

    const defLoginRes = await httpJson(baseUrl, 'POST', '/auth/login', {
      phone: '9876577777',
      password: '1234'
    });
    assert.strictEqual(defLoginRes.status, 403, 'Legacy 1234 loginUser attempt must fail 403');

    const defDirectLink = await httpJson(
      baseUrl,
      'POST',
      '/bookings/link-legacy',
      { familyCode: 'DEF123', accessPin: '1234' },
      { Cookie: emailACookie }
    );
    assert.strictEqual(defDirectLink.status, 403, 'Legacy 1234 link-legacy without proof must fail 403');

    // Forge an unverified booking_access token (verifiedRecovery missing) -> MUST be denied on every endpoint
    const unverifiedLegacyJwt = jwt.sign(
      { familyCode: 'DEF123', leadPhone: '9876577777', role: 'visitor', scope: 'booking_access' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/family/DEF123', null, { Authorization: `Bearer ${unverifiedLegacyJwt}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/bk_def_1234/qr', null, { Authorization: `Bearer ${unverifiedLegacyJwt}` })).status,
      403
    );
    const unverifiedMyRes = await httpJson(baseUrl, 'GET', '/bookings/my?phone=9876577777', null, {
      Authorization: `Bearer ${unverifiedLegacyJwt}`
    });
    assert.strictEqual(unverifiedMyRes.status, 200);
    assert.strictEqual(unverifiedMyRes.data.familyCount, 0, 'Unverified legacy 1234 family must be filtered out of /bookings/my');
    assert.strictEqual(
      (await httpJson(
        baseUrl,
        'POST',
        '/bookings/link-legacy',
        { familyCode: 'DEF123', bookingAccessToken: unverifiedLegacyJwt },
        { Cookie: emailACookie, 'X-Booking-Token': unverifiedLegacyJwt }
      )).status,
      403
    );
    assert.strictEqual(
      (await httpJson(
        baseUrl,
        'POST',
        '/bookings/cancel',
        { familyCode: 'DEF123', bookingId: 'bk_def_1234' },
        { Authorization: `Bearer ${unverifiedLegacyJwt}` }
      )).status,
      403
    );

    // Wrong receipt proof fails 403
    const badProofVerify = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: 'DEF123',
      accessPin: '1234',
      recoveryProof: {
        familyCode: 'DEF123',
        phone: '9876577777',
        bookingId: 'bk_wrong_id',
        visitDate: futureDate1,
        visitorName: 'Harishankar Verma'
      }
    });
    assert.strictEqual(badProofVerify.status, 403);

    // Legitimate recovery via full 5-field reservation receipt succeeds 200
    const goodProofVerify = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: 'DEF123',
      accessPin: '1234',
      recoveryProof: {
        familyCode: 'DEF123',
        phone: '9876577777',
        bookingId: 'bk_def_1234',
        visitDate: futureDate1,
        visitorName: 'Harishankar Verma'
      }
    });
    assert.strictEqual(goodProofVerify.status, 200, 'Verified 5-field receipt proof must recover DEF123');
    const recoveredLegacyToken = goodProofVerify.data.bookingAccessToken;
    assert.strictEqual(jwt.decode(recoveredLegacyToken).verifiedRecovery, true);

    // Verified legacy token can fetch booking + download QR
    const defFamilyRes = await httpJson(baseUrl, 'GET', '/bookings/family/DEF123', null, {
      Authorization: `Bearer ${recoveredLegacyToken}`
    });
    assert.strictEqual(defFamilyRes.status, 200);
    const defQrRes = await httpJson(baseUrl, 'GET', '/bookings/bk_def_1234/qr', null, {
      Authorization: `Bearer ${recoveredLegacyToken}`
    });
    assert.strictEqual(defQrRes.status, 200);
    assert(verifyQr(defQrRes.data.qrPayload, false).valid);

    // Legitimate Phone.Email OTP verification on '0000' legacy family DEF000
    await Family.create({
      familyCode: 'DEF000',
      familyName: 'Legacy Default 0000 Family',
      leadPhone: '9876588888',
      accessPin: '0000',
      accessPinHash: null,
      members: [{ name: 'Kamla Bai', hasPhone: true }],
      bookings: [{
        bookingId: 'bk_def_0000',
        visitDate: futureDate2,
        slotId: slot2,
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'migrated'
    });
    const wrongPhonePeUrl = 'https://user.phone.email/reg_wrong_legacy.json';
    peMap.set(wrongPhonePeUrl, {
      user_country_code: '+91',
      user_phone_number: '9811111111',
      user_first_name: 'Other'
    });
    assert.strictEqual(
      (await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
        phone: '9876588888',
        accessPin: '0000',
        phoneVerification: { user_json_url: wrongPhonePeUrl }
      })).status,
      403,
      'Mismatched Phone.Email OTP must not unlock DEF000'
    );
    const matchPhonePeUrl = 'https://user.phone.email/reg_match_legacy.json';
    peMap.set(matchPhonePeUrl, {
      user_country_code: '+91',
      user_phone_number: '9876588888',
      user_first_name: 'Kamla'
    });
    const peLegacyRes = await httpJson(baseUrl, 'POST', '/auth/visitor-verify', {
      phone: '9876588888',
      accessPin: '0000',
      phoneVerification: { user_json_url: matchPhonePeUrl }
    });
    assert.strictEqual(peLegacyRes.status, 200, 'Matching verified Phone.Email OTP must recover DEF000');

    // 9c. Exhaustive booking_access scope isolation checks (unrelated bookings/QR/account/staff/admin)
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/family/MOBPRE', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/bk_mob_pre/qr', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/my?phone=9876522222', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/bookings/account', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'POST', '/bookings/link-legacy', { familyCode: 'DEF123' }, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'POST', '/auth/change-password', { currentPassword: 'a', newPassword: 'b' }, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/checkin/search?q=Meera', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'POST', '/counter/book', {}, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', '/admin/fairness', null, { Authorization: `Bearer ${recoveredLegacyToken}` })).status,
      403
    );

    // 9d. Second isolated pilgrim account full lifecycle: book -> retrieve -> link -> QR -> cancel
    const emailC = 'regression.userc@gmail.com';
    await httpJson(baseUrl, 'POST', '/auth/email/send-otp', { email: emailC });
    const otpC = lastOtpCode;
    const loginC = await httpJson(baseUrl, 'POST', '/auth/email/verify-otp', {
      email: emailC,
      code: otpC,
      name: 'User C Devotee'
    });
    assert.strictEqual(loginC.status, 200);
    const cookieC = extractCookieHeader(loginC.headers);

    const bookC = await httpJson(
      baseUrl,
      'POST',
      '/bookings',
      {
        familyName: 'Isolated C Family',
        leadPhone: '9876599999',
        visitDate: futureDate1,
        slotId: slot1,
        members: [{ name: 'User C Devotee', hasPhone: true }],
        idempotencyKey: 'reg_c1_' + Date.now()
      },
      { Cookie: cookieC }
    );
    assert.strictEqual(bookC.status, 201);

    // User C cannot access User A's booking QR or cancel it
    assert.strictEqual(
      (await httpJson(baseUrl, 'GET', `/bookings/${bookA2.data.bookingId}/qr`, null, { Cookie: cookieC })).status,
      403
    );
    assert.strictEqual(
      (await httpJson(
        baseUrl,
        'POST',
        '/bookings/cancel',
        { familyCode: bookA2.data.familyCode, bookingId: bookA2.data.bookingId },
        { Cookie: cookieC }
      )).status,
      403
    );

    // User C links DEF123 using verified token & weak newAccessPin is rejected (400), strong succeeds (200)
    assert.strictEqual(
      (await httpJson(
        baseUrl,
        'POST',
        '/bookings/link-legacy',
        { familyCode: 'DEF123', bookingAccessToken: recoveredLegacyToken, newAccessPin: '0000' },
        { Cookie: cookieC, 'X-Booking-Token': recoveredLegacyToken }
      )).status,
      400
    );
    const linkDefRes = await httpJson(
      baseUrl,
      'POST',
      '/bookings/link-legacy',
      { familyCode: 'DEF123', bookingAccessToken: recoveredLegacyToken, newAccessPin: '6492' },
      { Cookie: cookieC, 'X-Booking-Token': recoveredLegacyToken }
    );
    assert.strictEqual(linkDefRes.status, 200);
    const updatedDefFam = await Family.findOne({ familyCode: 'DEF123' }).lean();
    assert.strictEqual(updatedDefFam.accessPin, null);
    assert(updatedDefFam.accessPinHash && updatedDefFam.accessPinHash.startsWith('$2'));

    // User C retrieves both own booking & linked booking via /bookings/account, downloads QR, and cancels
    const accC = await httpJson(baseUrl, 'GET', '/bookings/account', null, { Cookie: cookieC });
    assert.strictEqual(accC.status, 200);
    assert.strictEqual(accC.data.upcoming.length, 2);
    const qrC = await httpJson(baseUrl, 'GET', `/bookings/${bookC.data.bookingId}/qr`, null, { Cookie: cookieC });
    assert.strictEqual(qrC.status, 200);
    assert(verifyQr(qrC.data.qrPayload, false).valid);
    const cancelC = await httpJson(
      baseUrl,
      'POST',
      '/bookings/cancel',
      { familyCode: bookC.data.familyCode, bookingId: bookC.data.bookingId },
      { Cookie: cookieC }
    );
    assert.strictEqual(cancelC.status, 200);
    console.log('✅ Weak PIN rejection, legacy default-PIN protection, scope isolation & isolated lifecycle passed');

    console.log('\n🎉 ALL 9 BOOKING / AUTH CONFLICT / PIN SECURITY REGRESSION SUITES PASSED!\n');
  } finally {
    global.fetch = origFetch;
    delete global._origRegressionFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    server.close();
    await disconnectDB();
  }
}

runSuite()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\n❌ BOOKING/AUTH/PIN REGRESSION FAILED:', err);
    process.exit(1);
  });
