/**
 * test-session-refresh-and-expiry.mjs
 *
 * End-to-End Integration + Real Headless Chrome Verification for:
 *  - 15-minute access token expiry recovery via httpOnly 7-day refresh cookie
 *  - Single-flight token refresh under simultaneous dashboard requests
 *  - Expired/revoked refresh token logout, cookie clearing, storage cleanup & login redirect
 *  - Preserved intended destination across session-expired re-authentication
 *  - Genuine 403 permission rejection (never triggers refresh, no stuck spinners)
 *  - Zero refreshToken leakage in JSON payloads or localStorage
 *  - Explicit logout server-side session revocation (tokenVersion increment)
 *  - Browser reload with stale auth state (recoverable vs unrecoverable)
 *  - Idempotent / zero duplicate mutations on auth retry
 *  - Devotee (My Bookings) + X-Booking-Token isolation preservation
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { spawn } from 'child_process';
import { createRequire } from 'module';

process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';

const require = createRequire(import.meta.url);
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { createApp } = require('../src/index.js');
const { env } = require('../src/config/env.js');
const { connectDB, disconnectDB } = require('../src/config/db.js');
const User = require('../src/models/User.js');
const Family = require('../src/models/Family.js');
const Slot = require('../src/models/Slot.js');
const OtpVerification = require('../src/models/OtpVerification.js');
const { getKolkataTime, addDaysToDateStr, getSlotDefinitions } = require('../src/services/slotsEngine.js');
const { hashAccessPin } = require('../src/services/pinSecurityService.js');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

function findBrowserBinary() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function extractCookies(res) {
  const out = {};
  const list = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  for (const raw of list) {
    const parts = String(raw).split(';');
    const [nv] = parts;
    const eq = nv.indexOf('=');
    if (eq > 0) {
      out[nv.slice(0, eq).trim()] = {
        value: nv.slice(eq + 1).trim(),
        raw: String(raw)
      };
    }
  }
  return out;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP command error'));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) {
          try { fn(msg.params); } catch {}
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval error: ${JSON.stringify(res.exceptionDetails.exception?.description || res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitFor(fn, timeoutMs = 15000, stepMs = 120) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise(r => setTimeout(r, stepMs));
  }
  throw new Error(lastErr ? lastErr.message : `Timed out after ${timeoutMs}ms waiting for condition`);
}

function makeBackdatedAccessJwt(user, secondsAgo = 960) {
  const nowSec = Math.floor(Date.now() / 1000);
  const role = user.role === 'visitor' ? 'pilgrim' : user.role;
  const userIdStr = user._id.toString();
  return jwt.sign(
    {
      id: userIdStr,
      userId: userIdStr,
      visitorId: userIdStr,
      username: user.username || null,
      phone: user.phone || null,
      email: user.email || null,
      role,
      name: user.name,
      familyCode: user.familyCode || null,
      tv: user.tokenVersion ?? 0,
      iat: nowSec - secondsAgo - 900,
      exp: nowSec - secondsAgo
    },
    env.JWT_ACCESS_SECRET
  );
}

function makeBackdatedRefreshJwt(user, secondsAgo = 120) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      id: user._id.toString(),
      role: user.role,
      tv: user.tokenVersion ?? 0,
      iat: nowSec - secondsAgo - 604800,
      exp: nowSec - secondsAgo
    },
    env.JWT_REFRESH_SECRET
  );
}

async function runTests() {
  console.log('\n══════════════════════════════════════════════════════════════════');
  console.log('  SESSION REFRESH, EXPIRY RECOVERY & BROWSER AUTH HARNESS');
  console.log('══════════════════════════════════════════════════════════════════\n');

  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Family.deleteMany({}),
    Slot.deleteMany({}),
    OtpVerification.deleteMany({})
  ]);

  const adminPass = 'AdmSess!2026';
  const staffPass = 'StfSess!2026';

  const adminUser = await User.create({
    username: 'sess_admin',
    passwordHash: await bcrypt.hash(adminPass, 10),
    role: 'admin',
    name: 'Session Admin',
    authProviders: ['local']
  });

  const staffUser = await User.create({
    username: 'sess_staff',
    passwordHash: await bcrypt.hash(staffPass, 10),
    role: 'staff',
    name: 'Session Staff',
    authProviders: ['local']
  });

  const { todayStr } = getKolkataTime();
  const futureDate = addDaysToDateStr(todayStr, 6);
  const futureSlot = getSlotDefinitions(futureDate, false)[0];

  const devoteeUser = await User.create({
    email: 'sess.devotee@example.com',
    isEmailVerified: true,
    phone: '9899112233',
    isPhoneVerified: true,
    role: 'pilgrim',
    name: 'Devotee Meera',
    familyCode: 'SESS01',
    authProviders: ['email']
  });

  const devoteeFam = await Family.create({
    familyCode: 'SESS01',
    familyName: 'Meera Parivar',
    leadPhone: '9899112233',
    ownerEmail: 'sess.devotee@example.com',
    userId: devoteeUser._id,
    accessPin: null,
    accessPinHash: await hashAccessPin('5839'),
    members: [{ name: 'Devotee Meera', hasPhone: true, phoneCount: 1 }],
    bookings: [{
      bookingId: 'bk_sess_dev_1',
      visitDate: futureDate,
      slotId: futureSlot.slotId,
      slotLabel: futureSlot.label,
      channel: 'online',
      status: 'confirmed',
      bookedAt: new Date().toISOString()
    }]
  });

  const legacyFam = await Family.create({
    familyCode: 'LEG901',
    familyName: 'Legacy Kashi Parivar',
    leadPhone: '9711223344',
    accessPin: null,
    accessPinHash: await hashAccessPin('6947'),
    members: [{ name: 'Harish', hasPhone: false }],
    bookings: [{
      bookingId: 'bk_leg_1',
      visitDate: futureDate,
      slotId: futureSlot.slotId,
      channel: 'online',
      status: 'confirmed',
      bookedAt: new Date().toISOString()
    }]
  });

  const server = http.createServer(createApp());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const appUrl = `http://127.0.0.1:${port}`;
  const apiUrl = `${appUrl}/api`;
  console.log(`[Test Server] Part A listening at ${appUrl}`);

  const browserServer = http.createServer(createApp());
  await new Promise(resolve => browserServer.listen(0, '127.0.0.1', resolve));
  const browserAppUrl = `http://127.0.0.1:${browserServer.address().port}`;
  console.log(`[Test Server] Part B isolated browser server at ${browserAppUrl}`);

  const rateServer = http.createServer(createApp({ rateLimitMax: 3 }));
  await new Promise(resolve => rateServer.listen(0, '127.0.0.1', resolve));
  const rateApiUrl = `http://127.0.0.1:${rateServer.address().port}/api`;

  const origFetch = global.fetch;
  const partAFetch = (url, opts = {}) =>
    origFetch(url, {
      ...opts,
      headers: {
        'X-Forwarded-For': '10.20.30.40',
        ...(opts.headers || {})
      }
    });
  const savedBrevoKey = process.env.BREVO_API_KEY;
  const savedBrevoSender = process.env.BREVO_SENDER_EMAIL;

  let browserProc = null;
  let profileDir = null;
  let cdp = null;

  try {
    // ── PART A: BACKEND AUTH & TOKEN LIFECYCLE TESTS ────────────────────────
    console.log('\n[Part A1] Login cookies, zero JSON refreshToken exposure, & 15m expiry recovery...');
    const loginRes = await partAFetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sess_admin', password: adminPass })
    });
    assert.strictEqual(loginRes.status, 200, 'Admin login must return 200');
    const loginJson = await loginRes.json();
    assert.ok(loginJson.token && loginJson.accessToken, 'Access token returned');
    assert.strictEqual(loginJson.refreshToken, undefined, 'refreshToken must NEVER be exposed in JSON login response');

    const cookies = extractCookies(loginRes);
    assert.ok(cookies.accessToken?.raw.toLowerCase().includes('httponly'), 'accessToken cookie must be httpOnly');
    assert.ok(cookies.refreshToken?.raw.toLowerCase().includes('httponly'), 'refreshToken cookie must be httpOnly');

    // Controlled 16-min expired access token -> expect 401 TOKEN_EXPIRED
    const expiredAdminAccess = makeBackdatedAccessJwt(adminUser, 60);
    const expiredInsightsRes = await partAFetch(`${apiUrl}/insights/crowd?date_str=${todayStr}`, {
      headers: { Authorization: `Bearer ${expiredAdminAccess}` }
    });
    assert.strictEqual(expiredInsightsRes.status, 401, 'Expired 15m access token must be rejected with 401');
    const expiredInsightsJson = await expiredInsightsRes.json();
    assert.strictEqual(expiredInsightsJson.code, 'TOKEN_EXPIRED');

    // Recover using httpOnly refreshToken cookie
    const refreshRes = await partAFetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${cookies.refreshToken.value}` }
    });
    assert.strictEqual(refreshRes.status, 200, 'Valid refresh cookie must rotate & return 200');
    const refreshJson = await refreshRes.json();
    assert.ok(refreshJson.token && refreshJson.user?.role === 'admin', 'Refresh returns fresh access token + safe user');
    assert.strictEqual(refreshJson.refreshToken, undefined, 'Refresh endpoint must NOT expose refreshToken in JSON');
    const rotatedCookies = extractCookies(refreshRes);
    assert.ok(rotatedCookies.accessToken?.value && rotatedCookies.refreshToken?.value, 'Rotated cookies set');

    const recoveredInsightsRes = await partAFetch(`${apiUrl}/insights/crowd?date_str=${todayStr}`, {
      headers: { Authorization: `Bearer ${refreshJson.token}` }
    });
    assert.strictEqual(recoveredInsightsRes.status, 200, 'Renewed access token must unlock insights route');
    console.log('[PASS] Part A1: Expired access token rejected (401); httpOnly refresh recovered session securely');

    // ── PART A2: Expired refresh token + Genuine 403 + Logout revocation ─────
    console.log('\n[Part A2] Expired refresh token rejection, genuine 403, and logout revocation...');
    const expiredRefresh = makeBackdatedRefreshJwt(adminUser, 60);
    const deadRefreshRes = await partAFetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${expiredRefresh}` }
    });
    assert.strictEqual(deadRefreshRes.status, 401, 'Expired refresh token must fail with 401');
    const deadRefreshJson = await deadRefreshRes.json();
    assert.strictEqual(deadRefreshJson.code, 'REFRESH_TOKEN_EXPIRED');
    assert.strictEqual(deadRefreshJson.error, 'Your session has expired. Please sign in again.');
    const clearedSetCookies = extractCookies(deadRefreshRes);
    assert.ok(clearedSetCookies.refreshToken && clearedSetCookies.accessToken, 'Failed refresh clears cookies');

    // Staff login & genuine 403 test
    const staffLoginRes = await partAFetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sess_staff', password: staffPass })
    });
    const staffCookies = extractCookies(staffLoginRes);
    const staffAdminAttempt = await partAFetch(`${apiUrl}/admin/fairness`, {
      headers: { Cookie: `accessToken=${staffCookies.accessToken.value}` }
    });
    assert.strictEqual(staffAdminAttempt.status, 403, 'Staff calling Admin route must return genuine 403');
    const staffAdminJson = await staffAdminAttempt.json();
    assert.strictEqual(staffAdminJson.code, 'FORBIDDEN_ROLE');

    const devJwt = makeBackdatedAccessJwt(devoteeUser, -300); // valid access token for devotee
    const pilgrimAdminAttempt = await partAFetch(`${apiUrl}/insights/crowd?date_str=${todayStr}`, {
      headers: { Authorization: `Bearer ${devJwt}` }
    });
    assert.strictEqual(pilgrimAdminAttempt.status, 403, 'Pilgrim calling Staff/Admin route must return genuine 403');
    assert.strictEqual((await pilgrimAdminAttempt.json()).code, 'FORBIDDEN_ROLE');

    // Create unversioned pre-upgrade production tokens (tv omitted) BEFORE logout to verify they cannot bypass revocation
    const unversionedAdminAccess = jwt.sign(
      { id: adminUser._id.toString(), userId: adminUser._id.toString(), role: 'admin', username: 'sess_admin' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );
    const unversionedAdminRefresh = jwt.sign(
      { id: adminUser._id.toString(), role: 'admin' },
      env.JWT_REFRESH_SECRET,
      { expiresIn: '7d' }
    );

    // Explicit logout revokes both versioned AND unversioned access/refresh tokens via tokenVersion
    const logoutRes = await partAFetch(`${apiUrl}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${rotatedCookies.refreshToken.value}; accessToken=${rotatedCookies.accessToken.value}` }
    });
    assert.strictEqual(logoutRes.status, 200);
    const replayRefreshAfterLogout = await partAFetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${rotatedCookies.refreshToken.value}` }
    });
    assert.strictEqual(replayRefreshAfterLogout.status, 401, 'Revoked refresh token after logout must fail with 401');
    assert.strictEqual((await replayRefreshAfterLogout.json()).code, 'SESSION_REVOKED');

    const replayAccessAfterLogout = await partAFetch(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${refreshJson.token}` }
    });
    assert.strictEqual(replayAccessAfterLogout.status, 401, 'Revoked access token after logout must fail with 401');

    const replayUnversionedAccess = await partAFetch(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${unversionedAdminAccess}` }
    });
    assert.strictEqual(replayUnversionedAccess.status, 401, 'Unversioned access token MUST NOT bypass logout revocation');
    assert.strictEqual((await replayUnversionedAccess.json()).code, 'SESSION_REVOKED');

    const replayUnversionedRefresh = await partAFetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${unversionedAdminRefresh}` }
    });
    assert.strictEqual(replayUnversionedRefresh.status, 401, 'Unversioned refresh token MUST NOT bypass logout revocation');
    assert.strictEqual((await replayUnversionedRefresh.json()).code, 'SESSION_REVOKED');

    // Verify password change rotates active credentials AND revokes previous sessions
    const preChangeLoginRes = await partAFetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sess_staff', password: staffPass })
    });
    const preChangeJson = await preChangeLoginRes.json();
    const preChangeCookies = extractCookies(preChangeLoginRes);
    const rotatedPass = 'StfSess!2027Rotated';
    const pwChangeRes = await partAFetch(`${apiUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${preChangeJson.token}`
      },
      body: JSON.stringify({ currentPassword: staffPass, newPassword: rotatedPass })
    });
    assert.strictEqual(pwChangeRes.status, 200, 'Password change must succeed and issue renewed credentials');
    const pwChangeJson = await pwChangeRes.json();
    assert.ok(pwChangeJson.token, 'Password change returns fresh access token');

    const oldAfterPwChange = await partAFetch(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${preChangeJson.token}` }
    });
    assert.strictEqual(oldAfterPwChange.status, 401, 'Old access token invalidated by password change');
    const oldRefreshAfterPwChange = await partAFetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `refreshToken=${preChangeCookies.refreshToken.value}` }
    });
    assert.strictEqual(oldRefreshAfterPwChange.status, 401, 'Old refresh token invalidated by password change');
    const newAfterPwChange = await partAFetch(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${pwChangeJson.token}` }
    });
    assert.strictEqual(newAfterPwChange.status, 200, 'Fresh access token issued after password change works');

    // Restore original staff password for subsequent tests
    const restorePwRes = await partAFetch(`${apiUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pwChangeJson.token}`
      },
      body: JSON.stringify({ currentPassword: rotatedPass, newPassword: staffPass })
    });
    assert.strictEqual(restorePwRes.status, 200);

    // Verify legitimate booking-scoped credentials stay preserved & usable on booking routes
    const scopedVerifyRes = await partAFetch(`${apiUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9711223344', accessPin: '6947' })
    });
    assert.strictEqual(scopedVerifyRes.status, 200);
    const scopedToken = (await scopedVerifyRes.json()).bookingAccessToken;
    const scopedFamRes = await partAFetch(`${apiUrl}/bookings/family/LEG901`, {
      headers: { 'X-Booking-Token': scopedToken }
    });
    assert.strictEqual(scopedFamRes.status, 200, 'Legitimate booking_access scoped token preserved cleanly');
    console.log('[PASS] Part A2: Expired/unversioned/password-changed revocation, genuine 403, and booking_access scope verified');

    // ── PART A3: Idempotency on retry prevents duplicate counter booking/cancel ─
    console.log('\n[Part A3] Zero duplicate bookings/cancellations across 401 retry...');
    const staffFreshRes = await partAFetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sess_staff', password: staffPass })
    });
    const staffFreshCookies = extractCookies(staffFreshRes);
    const freshStaffDoc = await User.findById(staffUser._id);
    const expiredStaffAccess = makeBackdatedAccessJwt(freshStaffDoc, 60);
    const cntKey = `cnt-retry-test-${Date.now()}`;

    const failedCounter401 = await partAFetch(`${apiUrl}/counter/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${expiredStaffAccess}`,
        'X-Idempotency-Key': cntKey
      },
      body: JSON.stringify({
        familyName: 'Retry Safe Family',
        visitDate: futureDate,
        slotId: futureSlot.slotId,
        memberCount: 2,
        idempotencyKey: cntKey
      })
    });
    assert.strictEqual(failedCounter401.status, 401);
    assert.strictEqual(await Family.countDocuments({ idempotencyKey: cntKey }), 0, '401 must happen before any DB mutation');

    const retryCounterOk = await partAFetch(`${apiUrl}/counter/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffFreshCookies.accessToken.value}`,
        'X-Idempotency-Key': cntKey
      },
      body: JSON.stringify({
        familyName: 'Retry Safe Family',
        visitDate: futureDate,
        slotId: futureSlot.slotId,
        memberCount: 2,
        idempotencyKey: cntKey
      })
    });
    assert.strictEqual(retryCounterOk.status, 201);
    const duplicateReplay = await partAFetch(`${apiUrl}/counter/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffFreshCookies.accessToken.value}`,
        'X-Idempotency-Key': cntKey
      },
      body: JSON.stringify({
        familyName: 'Retry Safe Family',
        visitDate: futureDate,
        slotId: futureSlot.slotId,
        memberCount: 2,
        idempotencyKey: cntKey
      })
    });
    assert.strictEqual(duplicateReplay.status, 200);
    assert.strictEqual((await duplicateReplay.json()).idempotentReplay, true);
    assert.strictEqual(await Family.countDocuments({ idempotencyKey: cntKey }), 1, 'Exactly one counter family created');
    const slotAfterCounter = await Slot.findOne({ date: futureDate, slotCode: futureSlot.slotId }).lean();
    assert.strictEqual(slotAfterCounter.counterBookedCount, 2, 'Counter quota incremented only once (2 seats)');
    console.log('[PASS] Part A3: 401 retry + idempotency key prevented duplicate mutations & quota double-deduction');

    // Reset adminUser tokenVersion via fresh login cleanly for Chrome tests
    const browserPath = findBrowserBinary();
    if (!browserPath) {
      console.log('\n[WARN] Chrome/Edge executable not found — skipping Part B browser tests.');
      return;
    }

    // ── PART B: REAL HEADLESS CHROME BROWSER TESTS ─────────────────────────
    console.log('\n[Part B] Launching real headless Chrome against built dist/...');
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yatra-auth-cdp-'));
    const cdpPort = 19555 + Math.floor(Math.random() * 1000);
    browserProc = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        '--window-size=1280,860',
        'about:blank'
      ],
      { stdio: 'ignore' }
    );

    const targets = await waitFor(async () => {
      const res = await origFetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await res.json();
      return list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    }, 15000, 250);

    cdp = new CdpClient(targets.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    const networkLog = [];
    const reqUrlById = new Map();
    cdp.on('Network.requestWillBeSent', (params) => {
      reqUrlById.set(params.requestId, {
        url: params.request.url,
        method: params.request.method
      });
    });
    cdp.on('Network.responseReceived', (params) => {
      const reqInfo = reqUrlById.get(params.requestId) || { url: params.response.url, method: '?' };
      networkLog.push({
        url: params.response.url,
        method: reqInfo.method,
        status: params.response.status
      });
    });

    const installInputHelper = async () => {
      await cdp.eval(`
        window.__setReactInput = (el, val) => {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, String(val));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
      `);
    };

    const signAdminInUi = async () => {
      await cdp.eval(`
        [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up'))?.click();
      `);
      await waitFor(() => cdp.eval(`return document.body.innerText.includes('Staff / Admin');`));
      await cdp.eval(`
        [...document.querySelectorAll('button.tab-btn')].find(b => b.textContent.includes('Staff / Admin')).click();
      `);
      await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="admin or staff"]'));`));
      await installInputHelper();
      await cdp.eval(`
        const inputs = [...document.querySelectorAll('form input')];
        window.__setReactInput(inputs[0], 'sess_admin');
        window.__setReactInput(inputs[1], '${adminPass}');
      `);
      await waitFor(() => cdp.eval(`return document.querySelectorAll('form input')[0]?.value === 'sess_admin';`));
      await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
      await waitFor(() => cdp.eval(`
        const t = document.body.innerText;
        return t.includes('Admin Insights Dashboard') &&
          t.includes('Zero Violations') &&
          t.includes('Crowd Level:') &&
          t.includes('Recorded Gate Occupancy');
      `));
    };

    await cdp.send('Page.navigate', { url: browserAppUrl });
    await waitFor(() => cdp.eval(`return document.readyState === 'complete' && document.body.innerText.includes('Yatra Sahayak');`));
    await signAdminInUi();

    // Verify localStorage has NO refreshToken
    const storedAfterLogin = await cdp.eval(`return JSON.parse(localStorage.getItem('yatra_auth') || 'null');`);
    assert.ok(storedAfterLogin?.token, 'localStorage stores access token');
    assert.strictEqual(storedAfterLogin.refreshToken, undefined, 'localStorage must NEVER store refreshToken');

    // ── BROWSER TEST 1: Single-flight refresh across simultaneous dashboard API requests ──
    console.log('\n[Browser Test 1] Expired 15m Admin accessToken + simultaneous Admin Insights reload...');
    const latestAdminDoc = await User.findById(adminUser._id);
    const expiredAccessCookie = makeBackdatedAccessJwt(latestAdminDoc, 90);

    // Replace ONLY accessToken cookie + localStorage.token with expired 15m JWT; leave 7d refreshToken cookie intact!
    await cdp.send('Network.setCookie', {
      name: 'accessToken',
      value: expiredAccessCookie,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true
    });
    await cdp.eval(`
      const auth = JSON.parse(localStorage.getItem('yatra_auth'));
      auth.token = ${JSON.stringify(expiredAccessCookie)};
      localStorage.setItem('yatra_auth', JSON.stringify(auth));
    `);

    const markB1 = networkLog.length;
    // Navigate away and back to Admin Insights so BOTH AdminInsightsPage (5 calls) AND AdminCloakroomPanel (4 calls) mount & fire simultaneously!
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Home')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('5-Day Crowd Forecast');`));
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Admin Insights')).click();
    `);
    await waitFor(() => cdp.eval(`
      return document.body.innerText.includes('Zero Violations') &&
        document.body.innerText.includes('Smart Cloakroom & Settlement Analytics') &&
        document.querySelectorAll('.loader-wrap, [aria-label="Loading"]').length === 0;
    `));

    const b1Requests = networkLog.slice(markB1);
    const refreshCallsB1 = b1Requests.filter(r => r.url.endsWith('/api/auth/refresh') && r.method === 'POST');
    const unauthorized401sB1 = b1Requests.filter(r => r.url.includes('/api/insights/') && r.status === 401);
    const recovered200sB1 = b1Requests.filter(r => r.url.includes('/api/insights/') && r.status === 200);
    const insightsDomText = await cdp.eval(`return document.body.innerText;`);

    assert.strictEqual(refreshCallsB1.length, 1, `Expected EXACTLY 1 single-flight /api/auth/refresh across simultaneous calls, got ${refreshCallsB1.length}`);
    assert.ok(unauthorized401sB1.length >= 2, 'Dashboard requests genuinely hit 401 before refresh');
    assert.ok(recovered200sB1.length >= 4, 'All Admin Insights requests retried cleanly & succeeded (200)');
    assert.ok(!insightsDomText.includes('Access denied'), 'Admin Insights must NOT show Access denied after 401 recovery');
    assert.ok(!insightsDomText.includes('Loading crowd prediction'), 'No stuck loading spinners after recovery');

    const storedAfterRefresh = await cdp.eval(`return JSON.parse(localStorage.getItem('yatra_auth') || 'null');`);
    assert.notStrictEqual(storedAfterRefresh?.token, expiredAccessCookie, 'localStorage token synced to renewed access token');
    assert.strictEqual(storedAfterRefresh?.refreshToken, undefined, 'localStorage still has zero refreshToken');
    console.log(`[PASS] Browser Test 1: ${unauthorized401sB1.length} simultaneous 401s shared 1 single-flight refresh; ${recovered200sB1.length} retried cleanly`);

    // ── BROWSER TEST 2: Reload with stale access token + valid refresh recovers ─
    console.log('\n[Browser Test 2] Browser reload with stale accessToken (valid vs expired refresh)...');
    const docForReload = await User.findById(adminUser._id);
    const staleJwt2 = makeBackdatedAccessJwt(docForReload, 120);
    await cdp.send('Network.setCookie', {
      name: 'accessToken',
      value: staleJwt2,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true
    });
    await cdp.eval(`
      const auth = JSON.parse(localStorage.getItem('yatra_auth'));
      auth.token = ${JSON.stringify(staleJwt2)};
      localStorage.setItem('yatra_auth', JSON.stringify(auth));
    `);

    const markB2a = networkLog.length;
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Session Admin') && document.body.innerText.includes('Admin Insights');`));
    await waitFor(() => {
      const slice = networkLog.slice(markB2a);
      return slice.some(r => r.url.endsWith('/api/auth/refresh') && r.status === 200) &&
        slice.some(r => r.url.endsWith('/api/auth/me') && r.status === 200);
    });
    const postReloadStored = await cdp.eval(`return JSON.parse(localStorage.getItem('yatra_auth') || 'null');`);
    assert.notStrictEqual(postReloadStored?.token, staleJwt2, 'Reload reconciled stale token cleanly');

    // Case 2B: Reload when BOTH accessToken AND refreshToken are expired -> clear storage, show expiry banner on Login!
    const deadRefreshJwt = makeBackdatedRefreshJwt(docForReload, 120);
    await cdp.send('Network.setCookie', {
      name: 'accessToken',
      value: staleJwt2,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true
    });
    await cdp.send('Network.setCookie', {
      name: 'refreshToken',
      value: deadRefreshJwt,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true
    });
    await cdp.eval(`
      const auth = JSON.parse(localStorage.getItem('yatra_auth'));
      auth.token = ${JSON.stringify(staleJwt2)};
      localStorage.setItem('yatra_auth', JSON.stringify(auth));
    `);

    await cdp.send('Page.reload', { ignoreCache: true });
    await waitFor(() => cdp.eval(`
      return document.body.innerText.includes('Your session has expired. Please sign in again.') &&
        document.body.innerText.includes('Login / Sign Up') &&
        localStorage.getItem('yatra_auth') === null;
    `));
    console.log('[PASS] Browser Test 2: Reload reconciled recoverable stale auth and forcefully logged out expired refresh with banner');

    // ── BROWSER TEST 3: Mid-session expiry on Counter Desk -> redirect -> re-login restores Counter Desk ─
    console.log('\n[Browser Test 3] Expired refresh mid-session preserves intended Counter Desk destination...');
    await signAdminInUi();
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Counter Desk')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Walk-in Counter Booking');`));

    const docB3 = await User.findById(adminUser._id);
    const deadAccB3 = makeBackdatedAccessJwt(docB3, 180);
    const deadRefB3 = makeBackdatedRefreshJwt(docB3, 180);
    await cdp.send('Network.setCookie', { name: 'accessToken', value: deadAccB3, domain: '127.0.0.1', path: '/', httpOnly: true });
    await cdp.send('Network.setCookie', { name: 'refreshToken', value: deadRefB3, domain: '127.0.0.1', path: '/', httpOnly: true });
    await cdp.eval(`
      const auth = JSON.parse(localStorage.getItem('yatra_auth'));
      auth.token = ${JSON.stringify(deadAccB3)};
      localStorage.setItem('yatra_auth', JSON.stringify(auth));
    `);

    await installInputHelper();
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="Mishra"]'), 'Expired Should Not Create');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('input[placeholder*="Mishra"]')?.value === 'Expired Should Not Create';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);

    await waitFor(() => cdp.eval(`
      return document.body.innerText.includes('Your session has expired. Please sign in again.') &&
        document.body.innerText.includes('Portal Sign In') &&
        localStorage.getItem('yatra_auth') === null;
    `));
    assert.strictEqual(await Family.countDocuments({ familyName: 'Expired Should Not Create' }), 0, 'Expired submission created zero DB records');

    // Re-login as admin -> MUST return directly to Walk-in Counter Booking!
    await cdp.eval(`
      [...document.querySelectorAll('button.tab-btn')].find(b => b.textContent.includes('Staff / Admin')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="admin or staff"]'));`));
    await installInputHelper();
    await cdp.eval(`
      const inputs = [...document.querySelectorAll('form input')];
      window.__setReactInput(inputs[0], 'sess_admin');
      window.__setReactInput(inputs[1], '${adminPass}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelectorAll('form input')[0]?.value === 'sess_admin';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Walk-in Counter Booking');`));
    console.log('[PASS] Browser Test 3: Expired refresh redirected to Login and re-login restored Counter Desk');

    // ── BROWSER TEST 4: Genuine 403 permission rejection triggers ZERO refresh & NO stuck spinners ──
    console.log('\n[Browser Test 4] Genuine 403 permission failure triggers ZERO refresh & NO stuck Loaders...');
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: '*://127.0.0.1:*/api/insights/*', requestStage: 'Request' }]
    });
    const fetchHandler = async (params) => {
      if (params.request.url.includes('/api/insights/')) {
        const bodyB64 = Buffer.from(JSON.stringify({
          code: 'FORBIDDEN_ROLE',
          error: 'Access denied: Insufficient privileges.'
        })).toString('base64');
        await cdp.send('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 403,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: bodyB64
        });
      } else {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId });
      }
    };
    const offFetch = cdp.on('Fetch.requestPaused', fetchHandler);

    const markB4 = networkLog.length;
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Admin Insights')).click();
    `);
    await waitFor(() => cdp.eval(`
      const txt = document.body.innerText;
      return txt.includes('Access denied. Please sign in with a Staff or Admin account.') &&
        txt.includes('Fairness audit data unavailable.') &&
        txt.includes('Crowd prediction unavailable.');
    `));

    const b4Slice = networkLog.slice(markB4);
    const b4RefreshCount = b4Slice.filter(r => r.url.endsWith('/api/auth/refresh')).length;
    const spinnerCount = await cdp.eval(`return document.querySelectorAll('[role="status"]').length;`);
    assert.strictEqual(b4RefreshCount, 0, 'Genuine 403 must NEVER trigger /api/auth/refresh');
    // Also verify Admin Insights panels have zero remaining spinner elements containing Loading...
    const stuckLoadingText = await cdp.eval(`
      const t = document.body.innerText;
      return /Loading (crowd prediction|integrations|fairness audit|privacy metrics|bookings breakdown)/.test(t);
    `);
    assert.strictEqual(stuckLoadingText, false, `Failed insights dashboard must not leave stuck loading spinners (found=${spinnerCount})`);

    offFetch();
    await cdp.send('Fetch.disable');
    console.log('[PASS] Browser Test 4: 403 never refreshed; failed Admin Insights exited all loading spinners cleanly');

    // ── BROWSER TEST 5: Devotee Email OTP login, auto-refresh on My Bookings, X-Booking-Token isolation & Logout ─
    console.log('\n[Browser Test 5] Devotee Email OTP session, My Bookings refresh, X-Booking-Token & Logout...');
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Logout')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Login / Sign Up') && localStorage.getItem('yatra_auth') === null;`));

    // Mock Brevo API fetch in Node process for Email OTP without using external network/credits
    let capturedEmailOtp = '';
    process.env.BREVO_API_KEY = 'xkeysib-mock-session-test-key';
    process.env.BREVO_SENDER_EMAIL = 'noreply@yatra-sahayak.org';
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://api.brevo.com/v3/smtp/email')) {
        const parsed = JSON.parse(opts.body);
        const m = String(parsed.textContent || '').match(/\b(\d{6})\b/);
        if (m) capturedEmailOtp = m[1];
        return new Response(JSON.stringify({ messageId: '<sess-mock@test>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(url, opts);
    };

    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Email OTP Login');`));
    await cdp.eval(`
      [...document.querySelectorAll('button.segmented-btn')].find(b => b.textContent.includes('Email OTP Login')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[type="email"]'));`));
    await installInputHelper();
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[type="email"]'), 'sess.devotee@example.com');
    `);
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => Boolean(capturedEmailOtp));
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="123456"]'));`));
    await installInputHelper();
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="123456"]'), '${capturedEmailOtp}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('input[placeholder*="123456"]')?.value === '${capturedEmailOtp}';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Devotee Meera');`));

    // Expire devotee accessToken cookie -> navigate to My Bookings -> auto-refreshes & loads SESS01 booking!
    const devDocFresh = await User.findById(devoteeUser._id);
    const expiredDevJwt = makeBackdatedAccessJwt(devDocFresh, 60);
    await cdp.send('Network.setCookie', { name: 'accessToken', value: expiredDevJwt, domain: '127.0.0.1', path: '/', httpOnly: true });
    await cdp.eval(`
      const auth = JSON.parse(localStorage.getItem('yatra_auth'));
      auth.token = ${JSON.stringify(expiredDevJwt)};
      localStorage.setItem('yatra_auth', JSON.stringify(auth));
    `);

    const markB5 = networkLog.length;
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('My Bookings')).click();
    `);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('Upcoming Bookings (1)') &&
        t.includes('SESS01') &&
        !t.includes('Loading your darshan bookings');
    `));
    const devRefreshCalls = networkLog.slice(markB5).filter(r => r.url.endsWith('/api/auth/refresh') && r.status === 200);
    assert.strictEqual(devRefreshCalls.length, 1, 'Devotee My Bookings auto-refreshed expired token once');

    // Now test "Find an existing booking" (X-Booking-Token) alongside active Devotee Email OTP login
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Find Existing Booking')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Verify & View Booking');`));
    await installInputHelper();
    await cdp.eval(`
      const inputs = [...document.querySelectorAll('input')];
      const phoneIn = inputs.find(i => i.placeholder && i.placeholder.includes('9876543210'));
      const pinIn = inputs.find(i => i.placeholder && i.placeholder.includes('PIN'));
      window.__setReactInput(phoneIn, '9711223344');
      window.__setReactInput(pinIn, '6947');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('input[placeholder*="PIN"]')?.value === '6947';`));
    await cdp.eval(`
      [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify & View Booking')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Legacy Kashi Parivar') && document.body.innerText.includes('LEG901');`));
    console.log('[PASS] Browser Test 5: Devotee auto-refresh on My Bookings + X-Booking-Token legacy retrieval passed');

    // Clean logout in Chrome & confirm storage cleared
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Logout')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Login / Sign Up') && localStorage.getItem('yatra_auth') === null;`));

    // ── PART C: PROXY CLIENT IP ISOLATION, GENUINE 429 & RETRY-AFTER BOUNDING ──
    console.log('\n[Part C] Verifying Render trust proxy IP isolation, genuine 429 + Retry-After...');
    const ipAReqs = [];
    for (let i = 0; i < 4; i++) {
      ipAReqs.push(await origFetch(`${rateApiUrl}/crowd/forecast`, { headers: { 'X-Forwarded-For': '198.51.100.10' } }));
    }
    assert.strictEqual(ipAReqs[0].status, 200);
    assert.strictEqual(ipAReqs[2].status, 200);
    assert.strictEqual(ipAReqs[3].status, 429, '4th request from same forwarded IP must hit 429');
    const retryAfterHdr = ipAReqs[3].headers.get('Retry-After');
    assert.ok(retryAfterHdr && Number(retryAfterHdr) >= 1, `Expected valid Retry-After header, got ${retryAfterHdr}`);

    const ipBRes = await origFetch(`${rateApiUrl}/crowd/forecast`, { headers: { 'X-Forwarded-For': '198.51.100.20' } });
    assert.strictEqual(ipBRes.status, 200, 'Distinct X-Forwarded-For IP behind trust proxy must keep independent bucket');
    const healthExempt = await origFetch(`${rateApiUrl}/health`, { headers: { 'X-Forwarded-For': '198.51.100.10' } });
    assert.strictEqual(healthExempt.status, 200, '/api/health stays responsive under rate pressure');

    // Ensure we genuinely leave HomePage (unmount forecast cards) before intercepting Home's /crowd/forecast fetch
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Guidelines'))?.click();
    `);
    await waitFor(() => cdp.eval(`
      return !document.querySelector('.forecast-day-card') &&
        document.body.innerText.includes('Daily Temple Aarti Schedule');
    `));

    // Verify real compiled React bundle respects HTTP 429 + Retry-After cleanly (bounded 1-shot retry on GET, zero /auth/refresh)
    let interceptedForecastCount = 0;
    const unsubFetch = cdp.on('Fetch.requestPaused', async (ev) => {
      if (ev.request.url.includes('/api/crowd/forecast')) {
        interceptedForecastCount++;
        if (interceptedForecastCount === 1) {
          await cdp.send('Fetch.fulfillRequest', {
            requestId: ev.requestId,
            responseCode: 429,
            responseHeaders: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Retry-After', value: '1' }
            ],
            body: Buffer.from(JSON.stringify({ error: 'Too many requests', retryAfterSeconds: 1 })).toString('base64')
          });
          return;
        }
      }
      await cdp.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => {});
    });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*crowd/forecast*' }] });
    const markC = networkLog.length;
    const startedAtC = Date.now();
    await cdp.eval(`
      [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Home')).click();
    `);
    await waitFor(() => cdp.eval(`
      return document.querySelectorAll('.forecast-day-card').length >= 5;
    `));
    const elapsedC = Date.now() - startedAtC;
    await cdp.send('Fetch.disable');
    unsubFetch();
    const partCLogs = networkLog.slice(markC);
    const refreshCallsC = partCLogs.filter(r => r.url.endsWith('/api/auth/refresh'));
    assert.strictEqual(interceptedForecastCount, 2, `Expected 1 initial 429 + 1 bounded Retry-After retry (2 total), got ${interceptedForecastCount}`);
    assert.ok(elapsedC >= 850, `Expected bounded Retry-After delay (~1000ms), elapsed=${elapsedC}ms`);
    assert.strictEqual(refreshCallsC.length, 0, 'HTTP 429 must NEVER trigger /api/auth/refresh');
    console.log(`[PASS] Part C: Render trust proxy IP isolation, genuine 429 Retry-After header & bounded Chrome retry (${elapsedC}ms, 2 calls, 0 refresh) verified`);

    console.log('\n🎉 ALL SESSION REFRESH, EXPIRY & HEADLESS CHROME TESTS PASSED!\n');
  } finally {
    global.fetch = origFetch;
    if (savedBrevoKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = savedBrevoSender;

    if (cdp) cdp.close();
    if (browserProc) {
      try { browserProc.kill('SIGKILL'); } catch {}
    }
    await new Promise(r => setTimeout(r, 350));
    if (profileDir) {
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    }
    server.close();
    browserServer.close();
    rateServer.close();
    await disconnectDB();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n❌ SESSION REFRESH & EXPIRY TEST FAILED:', err);
    process.exit(1);
  });
