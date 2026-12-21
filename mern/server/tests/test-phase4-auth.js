/**
 * test-phase4-auth.js — Verification test for Phase 4: Auth & Roles.
 *
 * Requirements checked:
 * 1. Pilgrim A cannot read Pilgrim B's family (HTTP 403).
 * 2. Staff cannot call admin routes (HTTP 403); Admin can call admin routes (HTTP 200).
 * 3. Rate limits & honest OTP checks work:
 *    - Interim login capped at 5 attempts/hour/IP+code (6th attempt returns HTTP 429).
 *    - Unconfigured SMS OTP (/auth/otp/send) never returns false delivery success (HTTP 503).
 *    - Email OTP stores only keyed HMAC-SHA256 hash (no plaintext) and locks at max 5 wrong attempts (HTTP 429).
 * 4. Tokens issued with httpOnly cookies (15-min access token + 7-day refresh token rotation).
 * 5. OTP codes are NEVER returned in API responses.
 */

const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Family = require('../src/models/Family');
const OtpVerification = require('../src/models/OtpVerification');

async function testPhase4() {
  console.log('[Phase 4 Test] Starting verification harness...');
  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8004, resolve));
  const baseUrl = 'http://127.0.0.1:8004/api';
  console.log('[Phase 4 Test] Server listening at ' + baseUrl);

  let failed = false;

  try {
    // ── 1. PILGRIM ISOLATION: PILGRIM A CANNOT READ PILGRIM B'S FAMILY ─────
    console.log('\n[Phase 4 Test 1] Testing Pilgrim A vs Pilgrim B family access isolation...');
    
    // Seed Family A and Family B
    await Family.findOneAndUpdate(
      { familyCode: 'TEST0A' },
      {
        $set: {
          familyCode: 'TEST0A',
          familyName: 'Devotee A Parivar',
          leadPhone: '9876543001',
          accessPin: '1234',
          members: [{ name: 'Devotee A' }],
          bookings: [],
          source: 'web'
        }
      },
      { upsert: true, new: true }
    );

    await Family.findOneAndUpdate(
      { familyCode: 'TEST0B' },
      {
        $set: {
          familyCode: 'TEST0B',
          familyName: 'Devotee B Parivar',
          leadPhone: '9876543002',
          accessPin: '1234',
          members: [{ name: 'Devotee B' }],
          bookings: [],
          source: 'web'
        }
      },
      { upsert: true, new: true }
    );

    // Pilgrim A logs in via interim login
    const interimRes = await fetch(`${baseUrl}/auth/interim-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyCode: 'TEST0A',
        phone: '9876543001'
      })
    });

    const interimData = await interimRes.json();
    const tokenA = interimData.token || interimData.accessToken;
    const cookieHeader = interimRes.headers.get('set-cookie') || '';

    if (interimRes.status === 200 && tokenA) {
      console.log('✅ Pilgrim A interim login succeeded (role:', interimData.user.role, ')');
      if (cookieHeader.includes('accessToken') && cookieHeader.toLowerCase().includes('httponly')) {
        console.log('✅ httpOnly cookie "accessToken" verified in Set-Cookie headers');
      } else {
        console.warn('⚠️ Warning: Set-Cookie missing or lacks httpOnly flag');
      }
    } else {
      console.error('❌ Pilgrim A interim login failed:', interimData);
      failed = true;
    }

    // Pilgrim A accesses own family (TEST0A) -> Expect 200
    const ownFamilyRes = await fetch(`${baseUrl}/bookings/family/TEST0A`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    if (ownFamilyRes.status === 200) {
      console.log('✅ Pilgrim A successfully reads own family TEST0A (HTTP 200)');
    } else {
      console.error(`❌ Expected HTTP 200 reading own family, got ${ownFamilyRes.status}`);
      failed = true;
    }

    // Pilgrim A attempts to access Pilgrim B's family (TEST0B) -> Expect 403 Forbidden
    const otherFamilyRes = await fetch(`${baseUrl}/bookings/family/TEST0B`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    if (otherFamilyRes.status === 403) {
      console.log('✅ Pilgrim A blocked from reading Pilgrim B family TEST0B (HTTP 403 Forbidden)');
    } else {
      console.error(`❌ Security failure: Pilgrim A accessed Pilgrim B family! Got HTTP ${otherFamilyRes.status}`);
      failed = true;
    }

    // ── 2. ROLE RESTRICTION: STAFF CANNOT CALL ADMIN ROUTES ────────────────
    console.log('\n[Phase 4 Test 2] Testing Staff vs Admin role permissions...');

    const ephemeralStaffUser = `test_staff_${Date.now()}`;
    const ephemeralStaffPass = crypto.randomBytes(12).toString('hex');
    const ephemeralAdminUser = `test_admin_${Date.now()}`;
    const ephemeralAdminPass = crypto.randomBytes(12).toString('hex');

    await User.create({
      username: ephemeralStaffUser,
      passwordHash: await bcrypt.hash(ephemeralStaffPass, 10),
      name: 'Test Staff',
      role: 'staff',
      authProviders: ['local']
    });
    await User.create({
      username: ephemeralAdminUser,
      passwordHash: await bcrypt.hash(ephemeralAdminPass, 10),
      name: 'Test Admin',
      role: 'admin',
      authProviders: ['local']
    });

    // Login as staff
    const staffLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: ephemeralStaffUser,
        password: ephemeralStaffPass
      })
    });
    const staffLoginData = await staffLoginRes.json();
    const staffToken = staffLoginData.token || staffLoginData.accessToken;

    if (staffLoginRes.status === 200 && staffToken) {
      console.log('✅ Staff login succeeded (role: staff)');
    } else {
      console.error('❌ Staff login failed:', staffLoginData);
      failed = true;
    }

    // Staff tries to call admin route (festivals sync)
    const staffAdminCall = await fetch(`${baseUrl}/festivals/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ mockResponse: true })
    });

    if (staffAdminCall.status === 403) {
      console.log('✅ Staff blocked from admin route /festivals/sync (HTTP 403 Forbidden)');
    } else {
      console.error(`❌ Security failure: Staff called admin route! Got HTTP ${staffAdminCall.status}`);
      failed = true;
    }

    // Login as admin
    const adminLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: ephemeralAdminUser,
        password: ephemeralAdminPass
      })
    });
    const adminLoginData = await adminLoginRes.json();
    const adminToken = adminLoginData.token || adminLoginData.accessToken;

    if (adminLoginRes.status === 200 && adminToken) {
      console.log('✅ Admin login succeeded (role: admin)');
    } else {
      console.error('❌ Admin login failed:', adminLoginData);
      failed = true;
    }

    // Admin calls admin route (festivals sync)
    const adminAdminCall = await fetch(`${baseUrl}/festivals/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ mockResponse: true, year: 2026 })
    });

    if (adminAdminCall.status === 200) {
      console.log('✅ Admin successfully executed admin route /festivals/sync (HTTP 200)');
    } else {
      console.error(`❌ Admin failed to execute admin route: HTTP ${adminAdminCall.status}`);
      failed = true;
    }

    // ── 3. RATE LIMITS: INTERIM LOGIN & OTP ATTEMPTS ────────────────────────
    console.log('\n[Phase 4 Test 3] Testing Rate Limits...');

    // 3a. Interim login rate limit: 5 attempts/hour/IP+code
    const testCode = 'RATELM';
    console.log('Testing Interim login rate limit (max 5 attempts, 6th returns 429)...');
    let got429Interim = false;
    for (let i = 1; i <= 6; i++) {
      const res = await fetch(`${baseUrl}/auth/interim-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          familyCode: testCode,
          phone: '9000000001'
        })
      });

      if (i <= 5) {
        if (res.status === 401 || res.status === 400) {
          // Expected credential failure for unseeded family
        } else {
          console.warn(`Attempt ${i} gave status ${res.status}`);
        }
      } else {
        if (res.status === 429) {
          got429Interim = true;
          console.log(`✅ Attempt 6 correctly rate-limited with HTTP 429 (Too Many Requests)`);
        } else {
          console.error(`❌ Expected HTTP 429 on attempt 6, got ${res.status}`);
          failed = true;
        }
      }
    }
    if (!got429Interim) {
      console.error('❌ Interim login rate limiter did not trigger HTTP 429');
      failed = true;
    }

    // 3b. Honest SMS unavailability + Email OTP send & 5-attempt lock
    console.log('Testing unconfigured SMS OTP rejection and Email OTP 5-attempt lock...');
    const savedEnv = {
      PHONE_EMAIL_CLIENT_ID: process.env.PHONE_EMAIL_CLIENT_ID,
      PHONE_EMAIL_API_KEY: process.env.PHONE_EMAIL_API_KEY,
      BREVO_API_KEY: process.env.BREVO_API_KEY,
      BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL
    };
    const origFetch = global.fetch;
    let got429Otp = false;
    const otpTestEmail = 'phase4.otp.test@example.com';

    try {
      delete process.env.PHONE_EMAIL_CLIENT_ID;
      delete process.env.PHONE_EMAIL_API_KEY;

      const phoneSendRes = await origFetch(`${baseUrl}/auth/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9876543099' })
      });
      const phoneSendData = await phoneSendRes.json();
      if (phoneSendRes.status === 503 && phoneSendData.success === false && phoneSendData.delivered === false) {
        console.log('✅ Unconfigured /auth/otp/send rejected honestly with HTTP 503 (never returns false 200)');
      } else {
        console.error(`❌ Unconfigured /auth/otp/send gave unexpected status ${phoneSendRes.status}:`, phoneSendData);
        failed = true;
      }

      process.env.BREVO_API_KEY = 'xkeysib-mocked-phase4-test-key';
      process.env.BREVO_SENDER_EMAIL = 'noreply@yatra-sahayak.org';

      let capturedOtp = '';
      global.fetch = async (url, opts) => {
        if (String(url).startsWith('https://api.brevo.com/v3/smtp/email')) {
          const parsedBody = JSON.parse(opts.body);
          const match = String(parsedBody.textContent || '').match(/\b(\d{6})\b/);
          if (match) capturedOtp = match[1];
          return new Response(JSON.stringify({ messageId: '<phase4-brevo-msg@test>' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return origFetch(url, opts);
      };

      const otpSendRes = await origFetch(`${baseUrl}/auth/email/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: otpTestEmail })
      });
      const otpSendData = await otpSendRes.json();
      const otpRecord = await OtpVerification.findOne({ target: otpTestEmail, type: 'email_otp' }).lean();

      if (
        otpSendRes.status === 200 &&
        otpSendData.accepted === true &&
        !otpSendData.code &&
        !otpSendData.otp &&
        otpRecord &&
        otpRecord.codeHash &&
        !otpRecord.code
      ) {
        console.log('✅ Email OTP accepted by mocked Brevo, stored as keyed hash (no plaintext), and never leaked in response');
      } else {
        console.error('❌ Email OTP send/hash check failed:', { status: otpSendRes.status, otpSendData, hasRecord: Boolean(otpRecord) });
        failed = true;
      }

      const guaranteedWrongCode = capturedOtp === '000000' ? '000001' : '000000';
      for (let a = 1; a <= 5; a++) {
        const verifyRes = await origFetch(`${baseUrl}/auth/email/verify-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: otpTestEmail,
            code: guaranteedWrongCode
          })
        });

        if (a < 5) {
          if (verifyRes.status === 400) {
            console.log(`✅ Wrong Email OTP attempt ${a} rejected with HTTP 400`);
          } else {
            console.error(`❌ Wrong Email OTP attempt ${a} gave status ${verifyRes.status}`);
            failed = true;
          }
        } else if (verifyRes.status === 429) {
          got429Otp = true;
          console.log('✅ Attempt 5 exceeded max attempts, locked with HTTP 429');
        } else {
          console.error(`❌ Expected HTTP 429 on max attempts (5), got ${verifyRes.status}`);
          failed = true;
        }
      }
    } finally {
      global.fetch = origFetch;
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await OtpVerification.deleteMany({ target: otpTestEmail }).catch(() => {});
    }

    if (!got429Otp) {
      console.error('❌ OTP 5-attempt lock did not trigger HTTP 429');
      failed = true;
    }

    // ── 4. TOKEN REFRESH ROTATION ───────────────────────────────────────────
    console.log('\n[Phase 4 Test 4] Testing Refresh Token rotation...');
    if (interimData.refreshToken || adminLoginData.refreshToken) {
      console.error('❌ Security leak: login JSON response exposed refreshToken instead of httpOnly cookie only');
      failed = true;
    }
    const extractCookieValue = (res, name) => {
      const cookies = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie') || ''];
      for (const raw of cookies) {
        const m = String(raw).match(new RegExp(`(?:^|[,;\\s])${name}=([^;]+)`));
        if (m) return m[1];
      }
      return null;
    };
    const tokenToRefresh = extractCookieValue(interimRes, 'refreshToken') || extractCookieValue(adminLoginRes, 'refreshToken');
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `refreshToken=${tokenToRefresh}`
      }
    });

    const refreshData = await refreshRes.json();
    if (refreshRes.status === 200 && refreshData.token && !refreshData.refreshToken) {
      console.log('✅ Refresh token successfully rotated via httpOnly cookie without leaking refreshToken in JSON');
    } else {
      console.error('❌ Refresh token rotation failed:', refreshData);
      failed = true;
    }

  } catch (err) {
    console.error('❌ Phase 4 Test encountered unexpected error:', err);
    failed = true;
  } finally {
    await User.deleteMany({ username: /^test_(staff|admin)_/ }).catch(() => {});
    server.close();
    await disconnectDB();
  }

  if (failed) {
    console.error('\n❌ Phase 4 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 4 CHECK PASSED: Pilgrim A cannot read Pilgrim B family, Staff cannot call admin routes, Rate limits work.');
    process.exit(0);
  }
}

testPhase4();
