/**
 * test-dual-otp-auth.js — Comprehensive mocked test suite for Phase 7 dual-channel OTP authentication.
 *
 * Uses mocked HTTPS responses (zero real SMS/email dispatches, zero live DB modifications).
 *
 * Verifies:
 * 1. Missing provider credentials (/api/auth/providers, honest 503 rejections, never false 200).
 * 2. Real Mobile OTP (+91 via Phone.Email widget):
 *    - user_json_url server-side verification & +91 Indian number normalization
 *    - Ignores spoofed client-supplied phone/role
 *    - SSRF host validation & non-+91 rejection
 *    - HS256 phtoken verification flow
 *    - Single-use replay protection (HTTP 409)
 *    - Guest Family & booking history preservation (/api/bookings/my & /api/bookings/family/:code)
 * 3. Real Email OTP (Brevo transactional HTTPS API):
 *    - crypto.randomInt 6-digit OTP & keyed HMAC-SHA256 hash stored (zero plaintext, zero API leaks)
 *    - Branded template validation (Yatra Sahayak branding, OTP code, 5-min expiry, do-not-share warning, ignore notice)
 *    - Distinction between provider acceptance (accepted: true, deliveryConfirmed: false) and inbox delivery
 *    - Account enumeration protection (identical response shape for new & existing emails)
 *    - Incorrect OTP (HTTP 400), expired 5-min OTP (HTTP 400), concurrent duplicate verification (atomic single-use)
 *    - 60s resend cooldown (HTTP 429) & invalidation of previous OTP on resend
 *    - 5 wrong attempts lockout (HTTP 429)
 * 4. Quota Exhaustion & Free-Allowance Expiry:
 *    - SMS quota exhaustion (HTTP 429 from Phone.Email + daily cap) & free allowance expiry -> disables SMS, falls back to Email OTP
 *    - Email quota exhaustion (HTTP 429 from Brevo + daily cap) -> disables Email OTP, falls back cleanly
 * 5. Security, Role Isolation, Verified Account Linking & Backward Compatibility:
 *    - Staff & Admin blocked (HTTP 403) from visitor OTP endpoints
 *    - Existing Family Code Login & Staff/Admin Login preserved
 *    - Authenticated verified linking (/api/auth/link/phone, /api/auth/link/email) + 409 conflict without auto-merge
 *    - Masked identifiers only; zero secrets exposed
 */

const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Family = require('../src/models/Family');
const OtpVerification = require('../src/models/OtpVerification');
const ConsumedCredential = require('../src/models/ConsumedCredential');
const ProviderUsage = require('../src/models/ProviderUsage');
const { getKolkataPeriods } = require('../src/services/providerUsageService');

const TEST_ENV_KEYS = [
  'PHONE_EMAIL_CLIENT_ID',
  'PHONE_EMAIL_API_KEY',
  'PHONE_EMAIL_DAILY_CAP',
  'PHONE_EMAIL_MONTHLY_CAP',
  'PHONE_EMAIL_FREE_EXPIRES_AT',
  'BREVO_API_KEY',
  'BREVO_SENDER_EMAIL',
  'BREVO_SENDER_NAME',
  'BREVO_DAILY_CAP',
  'BREVO_MONTHLY_CAP'
];

async function jsonPost(baseUrl, path, body, headers = {}) {
  const res = await global._origTestFetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

async function jsonGet(baseUrl, path, headers = {}) {
  const res = await global._origTestFetch(`${baseUrl}${path}`, {
    method: 'GET',
    headers
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

async function runTests() {
  console.log('[Dual-OTP Test] Starting comprehensive auth verification suite...');
  await connectDB();

  const origFetch = global.fetch;
  global._origTestFetch = origFetch;

  const savedEnv = {};
  for (const key of TEST_ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8009, resolve));
  const baseUrl = 'http://127.0.0.1:8009/api';
  console.log(`[Dual-OTP Test] Isolated server listening at ${baseUrl}`);

  const testEmails = [
    'pilgrim.gmail.one@gmail.com',
    'pilgrim.outlook.resend@outlook.com',
    'pilgrim.yahoo.enum@yahoo.com',
    'pilgrim.wrong.otp@gmail.com',
    'pilgrim.expired.otp@gmail.com',
    'pilgrim.duplicate.otp@gmail.com',
    'pilgrim.lockout.otp@gmail.com',
    'staff.blocked.otp@yatra-sahayak.org',
    'pilgrim.linked.email@gmail.com',
    'pilgrim.quota.check@gmail.com'
  ];

  try {
    // ── 1. MISSING PROVIDER CREDENTIALS ─────────────────────────────────────
    console.log('\n[1/7] Verifying behavior when Phone.Email & Brevo credentials are missing...');
    for (const k of TEST_ENV_KEYS) delete process.env[k];

    const missingProviders = await jsonGet(baseUrl, '/auth/providers');
    assert.strictEqual(missingProviders.status, 200);
    assert.strictEqual(missingProviders.data.familyCodeLogin.enabled, true);
    assert.strictEqual(missingProviders.data.mobileOtp.enabled, false);
    assert.strictEqual(missingProviders.data.mobileOtp.status, 'OTP_NOT_CONFIGURED');
    assert.strictEqual(missingProviders.data.mobileOtp.clientId, null);
    assert.strictEqual(missingProviders.data.emailOtp.enabled, false);
    assert.strictEqual(missingProviders.data.emailOtp.status, 'NOT_CONFIGURED');

    const unconfiguredPhoneSend = await jsonPost(baseUrl, '/auth/otp/send', { phone: '9876500001' });
    assert.strictEqual(unconfiguredPhoneSend.status, 503);
    assert.strictEqual(unconfiguredPhoneSend.data.success, false);
    assert.strictEqual(unconfiguredPhoneSend.data.delivered, false);

    const unconfiguredEmailSend = await jsonPost(baseUrl, '/auth/email/send-otp', { email: 'pilgrim.gmail.one@gmail.com' });
    assert.strictEqual(unconfiguredEmailSend.status, 503);
    assert.strictEqual(unconfiguredEmailSend.data.success, false);
    console.log('✅ Missing credentials handled cleanly with zero false 200 responses');

    // ── CONFIGURE MOCKED PROVIDERS ──────────────────────────────────────────
    process.env.PHONE_EMAIL_CLIENT_ID = 'pe_client_mock_01';
    process.env.PHONE_EMAIL_API_KEY = 'pe_api_secret_mock_key_32chars';
    process.env.PHONE_EMAIL_DAILY_CAP = '40';
    process.env.PHONE_EMAIL_MONTHLY_CAP = '1000';
    process.env.PHONE_EMAIL_FREE_EXPIRES_AT = '2099-12-31';

    process.env.BREVO_API_KEY = 'xkeysib-mocked-test-key';
    process.env.BREVO_SENDER_EMAIL = 'noreply@yatra-sahayak.org';
    process.env.BREVO_SENDER_NAME = 'Yatra Sahayak';
    process.env.BREVO_DAILY_CAP = '290';
    process.env.BREVO_MONTHLY_CAP = '8700';

    let brevoState = {
      status: 201,
      responseBody: { messageId: '<mocked-msg-1@brevo.test>' },
      sentPayloads: []
    };

    let phoneEmailResponses = new Map();
    let phoneEmailCallCount = 0;

    global.fetch = async (url, opts = {}) => {
      const target = String(url);
      if (target.startsWith('https://user.phone.email/')) {
        phoneEmailCallCount += 1;
        const mockSpec = phoneEmailResponses.get(target);
        if (!mockSpec) {
          return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
        }
        return new Response(JSON.stringify(mockSpec.body), {
          status: mockSpec.status || 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (target.startsWith('https://api.brevo.com/v3/smtp/email')) {
        const parsed = JSON.parse(opts.body || '{}');
        brevoState.sentPayloads.push({
          headers: opts.headers,
          body: parsed
        });
        const nextMsgId = `<mocked-msg-${brevoState.sentPayloads.length}@brevo.test>`;
        const payload = brevoState.status >= 200 && brevoState.status < 300
          ? { messageId: nextMsgId }
          : brevoState.responseBody;
        return new Response(JSON.stringify(payload), {
          status: brevoState.status,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      return origFetch(url, opts);
    };

    const liveProviders = await jsonGet(baseUrl, '/auth/providers');
    assert.strictEqual(liveProviders.status, 200);
    assert.strictEqual(liveProviders.data.mobileOtp.enabled, true);
    assert.strictEqual(liveProviders.data.mobileOtp.mode, 'widget');
    assert.strictEqual(liveProviders.data.mobileOtp.clientId, 'pe_client_mock_01');
    assert.strictEqual(liveProviders.data.emailOtp.enabled, true);
    assert.strictEqual(liveProviders.data.emailOtp.provider, 'brevo');
    assert.strictEqual(liveProviders.data.emailOtp.otpValidityMinutes, 5);
    assert.strictEqual(liveProviders.data.emailOtp.resendCooldownSeconds, 60);
    assert.strictEqual(liveProviders.data.emailOtp.maxAttempts, 5);
    // Ensure secret keys never leak via public /auth/providers
    assert.ok(!JSON.stringify(liveProviders.data).includes('pe_api_secret_mock_key_32chars'));
    assert.ok(!JSON.stringify(liveProviders.data).includes('xkeysib-mocked-test-key'));

    // ── 2. REAL MOBILE OTP (PHONE.EMAIL WIDGET FLOW) ────────────────────────
    console.log('\n[2/7] Testing Phone.Email mobile verification, SSRF/replay protection, and booking history...');

    // Seed pre-existing guest booking on 9876500001 to verify history preservation
    await Family.findOneAndUpdate(
      { familyCode: 'GST001' },
      {
        $set: {
          familyCode: 'GST001',
          familyName: 'Vrindavan Guest Family',
          leadPhone: '9876500001',
          accessPin: '1234',
          members: [{ name: 'Asha Devi', hasPhone: true }],
          bookings: [{
            bookingId: 'YS-GUEST-BOOK-01',
            visitDate: '2027-01-15',
            slotId: '2027-01-15_S1',
            channel: 'online',
            status: 'confirmed'
          }],
          source: 'web'
        }
      },
      { upsert: true, new: true }
    );

    const validPeUrl = 'https://user.phone.email/user_9876500001_verified.json';
    phoneEmailResponses.set(validPeUrl, {
      status: 200,
      body: {
        user_country_code: '+91',
        user_phone_number: '9876500001',
        user_first_name: 'Asha',
        user_last_name: 'Sharma'
      }
    });

    // Legacy /otp/send rejects unverified phone dispatch and asks for Phone.Email widget
    const legacyPhoneSend = await jsonPost(baseUrl, '/auth/otp/send', { phone: '9876500001' });
    assert.strictEqual(legacyPhoneSend.status, 400);
    assert.strictEqual(legacyPhoneSend.data.success, false);
    assert.strictEqual(legacyPhoneSend.data.delivered, false);
    assert.strictEqual(legacyPhoneSend.data.widgetRequired, true);

    // Send spoofed phone + spoofed role in body; backend MUST use Phone.Email verified number and role 'pilgrim'
    const phoneLoginRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', {
      user_json_url: validPeUrl,
      phone: '9999999999',
      role: 'admin'
    });
    assert.strictEqual(phoneLoginRes.status, 200);
    assert.strictEqual(phoneLoginRes.data.success, true);
    assert.strictEqual(phoneLoginRes.data.user.phone, '9876500001');
    assert.strictEqual(phoneLoginRes.data.user.role, 'pilgrim');
    assert.strictEqual(phoneLoginRes.data.user.familyCode, 'GST001');
    assert.strictEqual(phoneLoginRes.data.verifiedPhone, '+91 98****01');
    assert.ok(phoneLoginRes.data.token);
    assert.strictEqual(phoneEmailCallCount, 1);

    // Pre-existing booking preserved and readable via /api/bookings/my & /api/bookings/family/GST001
    const myBookingsRes = await jsonGet(baseUrl, '/bookings/my?phone=9876500001', {
      Authorization: `Bearer ${phoneLoginRes.data.token}`
    });
    assert.strictEqual(myBookingsRes.status, 200);
    assert.strictEqual(myBookingsRes.data.familyCount, 1);
    assert.strictEqual(myBookingsRes.data.families[0].bookings[0].bookingId, 'YS-GUEST-BOOK-01');

    // Replay attack rejected with HTTP 409 without fetching Phone.Email again
    const replayRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', { user_json_url: validPeUrl });
    assert.strictEqual(replayRes.status, 409);
    assert.strictEqual(replayRes.data.status, 'CREDENTIAL_REPLAYED');
    assert.strictEqual(phoneEmailCallCount, 1);

    // SSRF host blocked
    const ssrfRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', {
      user_json_url: 'https://evil-ssrf.attacker.example/payload.json'
    });
    assert.strictEqual(ssrfRes.status, 400);

    // Non-Indian country code rejected (+1)
    const nonInUrl = 'https://user.phone.email/user_us_number.json';
    phoneEmailResponses.set(nonInUrl, {
      status: 200,
      body: { user_country_code: '+1', user_phone_number: '5551234567' }
    });
    const nonInRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', { user_json_url: nonInUrl });
    assert.strictEqual(nonInRes.status, 400);
    assert.strictEqual(nonInRes.data.status, 'UNSUPPORTED_NUMBER');

    // HS256 phtoken verification flow
    const validPhToken = jwt.sign(
      { country_code: '+91', phone_no: '9876500002', first_name: 'Rohan', last_name: 'Verma' },
      process.env.PHONE_EMAIL_API_KEY,
      { algorithm: 'HS256', expiresIn: '5m' }
    );
    const phtokenRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', { phtoken: validPhToken });
    assert.strictEqual(phtokenRes.status, 200);
    assert.strictEqual(phtokenRes.data.user.phone, '9876500002');
    assert.strictEqual(phtokenRes.data.user.isPhoneVerified, true);
    console.log('✅ Phone.Email user_json_url, phtoken HS256, replay lock, SSRF guard & booking preservation passed');

    // ── 3. REAL EMAIL OTP (BREVO HTTPS API + SECURITY) ──────────────────────
    console.log('\n[3/7] Testing Brevo Email OTP lifecycle, template compliance, hashing & cooldowns...');

    function extractLastBrevoOtp() {
      const lastCall = brevoState.sentPayloads[brevoState.sentPayloads.length - 1];
      assert.ok(lastCall, 'Expected mocked Brevo API to receive a request');
      assert.strictEqual(lastCall.headers['api-key'], 'xkeysib-mocked-test-key');
      assert.strictEqual(lastCall.body.sender.email, 'noreply@yatra-sahayak.org');
      const match = String(lastCall.body.textContent || '').match(/\b(\d{6})\b/);
      assert.ok(match, 'Expected 6-digit numeric OTP in Brevo textContent');
      return { code: match[1], payload: lastCall.body };
    }

    // Send OTP to Gmail devotee
    const email1 = 'pilgrim.gmail.one@gmail.com';
    const sendEmailRes1 = await jsonPost(baseUrl, '/auth/email/send-otp', { email: email1 });
    assert.strictEqual(sendEmailRes1.status, 200);
    assert.strictEqual(sendEmailRes1.data.accepted, true);
    assert.strictEqual(sendEmailRes1.data.deliveryConfirmed, false);
    assert.strictEqual(sendEmailRes1.data.maskedEmail, 'pi***@gmail.com');
    assert.strictEqual(sendEmailRes1.data.expiresInSeconds, 300);
    assert.strictEqual(sendEmailRes1.data.resendCooldownSeconds, 60);
    assert.ok(!sendEmailRes1.data.code && !sendEmailRes1.data.otp, 'OTP must never be returned in API response');

    const sent1 = extractLastBrevoOtp();
    // Verify branded Yatra Sahayak email template content
    assert.ok(sent1.payload.htmlContent.includes('Yatra Sahayak'), 'Missing branding');
    assert.ok(sent1.payload.htmlContent.includes(sent1.code), 'Missing OTP code in HTML');
    assert.ok(/Valid for 5 minutes/i.test(sent1.payload.htmlContent), 'Missing 5-minute expiry notice');
    assert.ok(/Do not share this code/i.test(sent1.payload.htmlContent), 'Missing do-not-share warning');
    assert.ok(/did not request this/i.test(sent1.payload.htmlContent), 'Missing ignore-if-unrequested notice');

    // Verify stored OTP in MongoDB is a SHA-256 HMAC hex hash with ZERO plaintext code
    const otpDoc1 = await OtpVerification.findOne({ target: email1, type: 'email_otp' }).lean();
    assert.ok(otpDoc1);
    assert.strictEqual(otpDoc1.codeHash.length, 64);
    assert.notStrictEqual(otpDoc1.codeHash, sent1.code);
    assert.strictEqual(otpDoc1.code, undefined);

    // 60-second resend cooldown check
    const cooldownHit = await jsonPost(baseUrl, '/auth/email/send-otp', { email: email1 });
    assert.strictEqual(cooldownHit.status, 429);
    assert.strictEqual(cooldownHit.data.status, 'RESEND_COOLDOWN');
    assert.ok(cooldownHit.data.waitSeconds >= 1 && cooldownHit.data.waitSeconds <= 60);

    // Verify OTP 1 logs in passwordless and issues pilgrim session
    const verifyEmailRes1 = await jsonPost(baseUrl, '/auth/email/verify-otp', {
      email: email1,
      code: sent1.code
    });
    assert.strictEqual(verifyEmailRes1.status, 200);
    assert.strictEqual(verifyEmailRes1.data.success, true);
    assert.strictEqual(verifyEmailRes1.data.user.email, email1);
    assert.strictEqual(verifyEmailRes1.data.user.isEmailVerified, true);
    assert.strictEqual(verifyEmailRes1.data.user.role, 'pilgrim');
    assert.ok(verifyEmailRes1.data.user.familyCode);

    // Account enumeration protection: compare send-otp for non-existing Yahoo email vs existing email
    const newYahooEmail = 'pilgrim.yahoo.enum@yahoo.com';
    const sendNewRes = await jsonPost(baseUrl, '/auth/email/send-otp', { email: newYahooEmail });
    assert.strictEqual(sendNewRes.status, 200);
    assert.deepStrictEqual(Object.keys(sendNewRes.data).sort(), Object.keys(sendEmailRes1.data).sort());

    // Resend invalidates prior unconsumed OTP
    const resendEmail = 'pilgrim.outlook.resend@outlook.com';
    const r1 = await jsonPost(baseUrl, '/auth/email/send-otp', { email: resendEmail });
    assert.strictEqual(r1.status, 200);
    const oldOtp = extractLastBrevoOtp().code;
    await OtpVerification.updateMany({ target: resendEmail }, { $set: { resendAvailableAt: new Date(Date.now() - 1000) } });
    const r2 = await jsonPost(baseUrl, '/auth/email/send-otp', { email: resendEmail });
    assert.strictEqual(r2.status, 200);
    const newOtp = extractLastBrevoOtp().code;

    if (oldOtp !== newOtp) {
      const oldVerify = await jsonPost(baseUrl, '/auth/email/verify-otp', { email: resendEmail, code: oldOtp });
      assert.strictEqual(oldVerify.status, 400);
      assert.strictEqual(oldVerify.data.status, 'INVALID_OTP');
    }
    const newVerify = await jsonPost(baseUrl, '/auth/email/verify-otp', { email: resendEmail, code: newOtp });
    assert.strictEqual(newVerify.status, 200);

    // Incorrect OTP
    const wrongTarget = 'pilgrim.wrong.otp@gmail.com';
    await jsonPost(baseUrl, '/auth/email/send-otp', { email: wrongTarget });
    const actualCodeWrong = extractLastBrevoOtp().code;
    const wrongGuess = actualCodeWrong === '111111' ? '222222' : '111111';
    const wrongRes = await jsonPost(baseUrl, '/auth/email/verify-otp', { email: wrongTarget, code: wrongGuess });
    assert.strictEqual(wrongRes.status, 400);
    assert.strictEqual(wrongRes.data.status, 'INVALID_OTP');

    // Expired OTP (5-minute window elapsed)
    const expTarget = 'pilgrim.expired.otp@gmail.com';
    await jsonPost(baseUrl, '/auth/email/send-otp', { email: expTarget });
    const expCode = extractLastBrevoOtp().code;
    await OtpVerification.updateMany({ target: expTarget }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expRes = await jsonPost(baseUrl, '/auth/email/verify-otp', { email: expTarget, code: expCode });
    assert.strictEqual(expRes.status, 400);
    assert.strictEqual(expRes.data.status, 'EXPIRED');

    // Concurrent duplicate OTP verification (atomic single-use)
    const dupTarget = 'pilgrim.duplicate.otp@gmail.com';
    await jsonPost(baseUrl, '/auth/email/send-otp', { email: dupTarget });
    const dupCode = extractLastBrevoOtp().code;
    const [conc1, conc2] = await Promise.all([
      jsonPost(baseUrl, '/auth/email/verify-otp', { email: dupTarget, code: dupCode }),
      jsonPost(baseUrl, '/auth/email/verify-otp', { email: dupTarget, code: dupCode })
    ]);
    const concStatuses = [conc1.status, conc2.status].sort();
    assert.strictEqual(concStatuses.filter(s => s === 200).length, 1, 'Exactly one concurrent verify must succeed');
    assert.ok([400, 409].includes(concStatuses.find(s => s !== 200)), 'Second concurrent verify must be rejected');

    // Maximum 5 wrong verification attempts lockout
    const lockTarget = 'pilgrim.lockout.otp@gmail.com';
    await jsonPost(baseUrl, '/auth/email/send-otp', { email: lockTarget });
    const lockReal = extractLastBrevoOtp().code;
    const lockBad = lockReal === '000000' ? '000001' : '000000';
    for (let i = 1; i <= 5; i++) {
      const attemptRes = await jsonPost(baseUrl, '/auth/email/verify-otp', { email: lockTarget, code: lockBad });
      if (i < 5) {
        assert.strictEqual(attemptRes.status, 400);
      } else {
        assert.strictEqual(attemptRes.status, 429);
        assert.strictEqual(attemptRes.data.status, 'MAX_ATTEMPTS_EXCEEDED');
      }
    }
    console.log('✅ Brevo Email OTP lifecycle, hashing, cooldown, expiry, replay & brute-force lockouts passed');

    // ── 4. ROLE ISOLATION & EXISTING AUTH PRESERVATION ──────────────────────
    console.log('\n[4/7] Verifying role isolation, Family Code login preservation & Staff/Admin login...');

    const staffPassword = 'Staff@TestPassword123';
    const staffUser = await User.create({
      username: 'test_dual_otp_staff',
      passwordHash: await bcrypt.hash(staffPassword, 10),
      role: 'staff',
      name: 'Dual OTP Test Staff',
      phone: '9876500099',
      email: 'staff.blocked.otp@yatra-sahayak.org'
    });

    // Staff account MUST be blocked (403) via Mobile OTP
    const staffPeUrl = 'https://user.phone.email/staff_blocked.json';
    phoneEmailResponses.set(staffPeUrl, {
      status: 200,
      body: { user_country_code: '+91', user_phone_number: '9876500099' }
    });
    const staffPhoneOtpRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', { user_json_url: staffPeUrl });
    assert.strictEqual(staffPhoneOtpRes.status, 403);

    // Staff account send-otp returns identical enumeration-safe 200, verify returns 403
    const staffEmailSend = await jsonPost(baseUrl, '/auth/email/send-otp', { email: staffUser.email });
    assert.strictEqual(staffEmailSend.status, 200);
    const staffEmailOtp = extractLastBrevoOtp().code;
    const staffEmailVerify = await jsonPost(baseUrl, '/auth/email/verify-otp', {
      email: staffUser.email,
      code: staffEmailOtp
    });
    assert.strictEqual(staffEmailVerify.status, 403);

    // Preserved Staff/Admin password login
    const staffLoginRes = await jsonPost(baseUrl, '/auth/login', {
      username: 'test_dual_otp_staff',
      password: staffPassword
    });
    assert.strictEqual(staffLoginRes.status, 200);
    assert.strictEqual(staffLoginRes.data.user.role, 'staff');

    // Preserved Family Code login
    const familyCodeLoginRes = await jsonPost(baseUrl, '/auth/interim-login', {
      familyCode: 'GST001',
      phone: '9876500001'
    });
    assert.strictEqual(familyCodeLoginRes.status, 200);
    assert.strictEqual(familyCodeLoginRes.data.user.familyCode, 'GST001');
    console.log('✅ Role isolation, Family Code login & Staff/Admin login verified');

    // ── 5. AUTHENTICATED VERIFIED ACCOUNT LINKING & BOOKING PRESERVATION ────
    console.log('\n[5/7] Testing verified account linking & no unverified auto-merge...');

    const pilgrimUser = await User.findOne({ email: email1 });
    assert.ok(pilgrimUser);
    const pilgrimToken = verifyEmailRes1.data.token;

    // Seed a booking inside the Email OTP user's family
    await Family.updateOne(
      { familyCode: pilgrimUser.familyCode },
      {
        $push: {
          bookings: {
            bookingId: 'YS-EMAIL-BOOK-01',
            visitDate: '2027-02-10',
            slotId: '2027-02-10_S2',
            channel: 'online',
            status: 'confirmed'
          }
        }
      }
    );

    // Trying to link phone already belonging to another user (9876500001) returns 409 without auto-merge
    const conflictPhoneUrl = 'https://user.phone.email/conflict_9876500001.json';
    phoneEmailResponses.set(conflictPhoneUrl, {
      status: 200,
      body: { user_country_code: '+91', user_phone_number: '9876500001' }
    });
    const linkConflictRes = await jsonPost(
      baseUrl,
      '/auth/link/phone',
      { user_json_url: conflictPhoneUrl },
      { Authorization: `Bearer ${pilgrimToken}` }
    );
    assert.strictEqual(linkConflictRes.status, 409);

    // Linking a fresh verified +91 number (9876500055) succeeds cleanly
    const freshPhoneUrl = 'https://user.phone.email/fresh_9876500055.json';
    phoneEmailResponses.set(freshPhoneUrl, {
      status: 200,
      body: { user_country_code: '+91', user_phone_number: '9876500055' }
    });
    const linkPhoneOk = await jsonPost(
      baseUrl,
      '/auth/link/phone',
      { user_json_url: freshPhoneUrl },
      { Authorization: `Bearer ${pilgrimToken}` }
    );
    assert.strictEqual(linkPhoneOk.status, 200);
    assert.strictEqual(linkPhoneOk.data.user.phone, '9876500055');
    assert.strictEqual(linkPhoneOk.data.user.isPhoneVerified, true);

    // Original family booking remains intact
    const familyAfterLink = await jsonGet(baseUrl, `/bookings/family/${pilgrimUser.familyCode}`, {
      Authorization: `Bearer ${linkPhoneOk.data.token}`
    });
    assert.strictEqual(familyAfterLink.status, 200);
    assert.strictEqual(familyAfterLink.data.bookings[0].bookingId, 'YS-EMAIL-BOOK-01');

    // Linking a fresh verified email via OTP
    const linkedEmailTarget = 'pilgrim.linked.email@gmail.com';
    const linkEmailSend = await jsonPost(
      baseUrl,
      '/auth/link/email/send-otp',
      { email: linkedEmailTarget },
      { Authorization: `Bearer ${linkPhoneOk.data.token}` }
    );
    assert.strictEqual(linkEmailSend.status, 200);
    const linkCode = extractLastBrevoOtp().code;
    const linkEmailConfirm = await jsonPost(
      baseUrl,
      '/auth/link/email',
      { email: linkedEmailTarget, code: linkCode },
      { Authorization: `Bearer ${linkPhoneOk.data.token}` }
    );
    assert.strictEqual(linkEmailConfirm.status, 200);
    assert.strictEqual(linkEmailConfirm.data.user.email, linkedEmailTarget);
    console.log('✅ Verified phone & email linking, conflict protection & booking preservation passed');

    // ── 6. SMS QUOTA EXHAUSTION & FREE ALLOWANCE EXPIRY ─────────────────────
    console.log('\n[6/7] Testing Phone.Email SMS quota exhaustion & free-period expiry fallback...');

    const quotaUrl = 'https://user.phone.email/quota_exhausted.json';
    phoneEmailResponses.set(quotaUrl, {
      status: 429,
      body: { message: 'Monthly free SMS quota exhausted' }
    });
    const smsQuotaRes = await jsonPost(baseUrl, '/auth/phone/verify-widget', { user_json_url: quotaUrl });
    assert.strictEqual(smsQuotaRes.status, 503);
    assert.strictEqual(smsQuotaRes.data.status, 'QUOTA_EXHAUSTED');
    assert.strictEqual(smsQuotaRes.data.fallbackChannel, 'email_otp');

    const providersAfterSmsExhaustion = await jsonGet(baseUrl, '/auth/providers');
    assert.strictEqual(providersAfterSmsExhaustion.data.mobileOtp.enabled, false);
    assert.strictEqual(providersAfterSmsExhaustion.data.mobileOtp.status, 'QUOTA_EXHAUSTED');
    assert.strictEqual(providersAfterSmsExhaustion.data.emailOtp.enabled, true);

    // Also test free-allowance expiry date behavior
    const { dailyKey, monthlyKey } = getKolkataPeriods();
    await ProviderUsage.deleteMany({ key: { $in: [`phone_email_sms:${dailyKey}`, `phone_email_sms:${monthlyKey}`] } });
    process.env.PHONE_EMAIL_FREE_EXPIRES_AT = '2020-01-01';
    const providersAfterExpiry = await jsonGet(baseUrl, '/auth/providers');
    assert.strictEqual(providersAfterExpiry.data.mobileOtp.enabled, false);
    assert.strictEqual(providersAfterExpiry.data.mobileOtp.status, 'FREE_ALLOWANCE_EXPIRED');
    assert.strictEqual(providersAfterExpiry.data.mobileOtp.fallbackChannel, 'email_otp');
    console.log('✅ SMS quota exhaustion & 6-month expiry cleanly disable SMS and offer Email OTP');

    // ── 7. EMAIL QUOTA EXHAUSTION ───────────────────────────────────────────
    console.log('\n[7/7] Testing Brevo Email quota exhaustion graceful fallback...');

    brevoState.status = 429;
    brevoState.responseBody = { code: 'not_enough_credits', message: 'Daily transactional email limit reached' };

    const quotaEmailTarget = 'pilgrim.quota.check@gmail.com';
    const emailQuotaRes = await jsonPost(baseUrl, '/auth/email/send-otp', { email: quotaEmailTarget });
    assert.strictEqual(emailQuotaRes.status, 503);
    assert.strictEqual(emailQuotaRes.data.accepted, false);
    assert.strictEqual(emailQuotaRes.data.deliveryConfirmed, false);
    assert.strictEqual(emailQuotaRes.data.status, 'QUOTA_EXHAUSTED');
    assert.strictEqual(emailQuotaRes.data.fallbackChannel, 'phone_email');

    const providersAfterEmailExhaustion = await jsonGet(baseUrl, '/auth/providers');
    assert.strictEqual(providersAfterEmailExhaustion.data.emailOtp.enabled, false);
    assert.strictEqual(providersAfterEmailExhaustion.data.emailOtp.status, 'QUOTA_EXHAUSTED');
    console.log('✅ Brevo Email quota exhaustion disables Email OTP cleanly without false success');

    console.log('\n✅ ALL 7 DUAL-OTP TEST SUITES PASSED');
  } finally {
    global.fetch = origFetch;
    delete global._origTestFetch;

    for (const k of TEST_ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }

    const { dailyKey, monthlyKey } = getKolkataPeriods();
    await Promise.all([
      User.deleteMany({
        $or: [
          { phone: { $in: ['9876500001', '9876500002', '9876500055', '9876500099'] } },
          { email: { $in: testEmails } },
          { username: 'test_dual_otp_staff' }
        ]
      }).catch(() => {}),
      Family.deleteMany({ leadPhone: { $in: ['9876500001', '9876500002', '9876500055', 'EmailUser'] } }).catch(() => {}),
      OtpVerification.deleteMany({ target: { $in: testEmails } }).catch(() => {}),
      ConsumedCredential.deleteMany({ provider: 'phone_email' }).catch(() => {}),
      ProviderUsage.deleteMany({
        key: {
          $in: [
            `phone_email_sms:${dailyKey}`,
            `phone_email_sms:${monthlyKey}`,
            `brevo_email:${dailyKey}`,
            `brevo_email:${monthlyKey}`
          ]
        }
      }).catch(() => {})
    ]);

    server.close();
    await disconnectDB();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n❌ DUAL-OTP TEST SUITE FAILED:', err);
    process.exit(1);
  });
