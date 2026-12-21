/**
 * test-deployment-and-auth-hardening.js — Verification for Phase 6, 7, 8 & 10 requirements:
 * 1. Idempotent admin/staff initialization preserves custom passwords across restarts.
 * 2. Temporary seeded users start with mustChangePassword=true and clear it via POST /api/auth/change-password.
 * 3. MongoDB URI inspector catches placeholders/unencoded characters and redacts passwords in logs.
 * 4. Server boots cleanly and serves /api/health, /api/slots, /api/crowd/forecast, and /api/chat with optional API keys omitted.
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';

const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const { connectDB, disconnectDB, redactMongoUri, inspectMongoUri } = require('../src/config/db');
const User = require('../src/models/User');
const Festival = require('../src/models/Festival');
const Config = require('../src/models/Config');
const { seedDefaultUsers } = require('../src/controllers/authController');
const { invalidateFestivalCache } = require('../src/services/slotsEngine');
const panchangService = require('../src/services/panchangService');
const festivalsIntegration = require('../src/integrations/festivals');
const { app } = require('../src/index');

let server = null;

async function run() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   DEPLOYMENT, IDEMPOTENT AUTH & DB VALIDATION SUITE       ');
  console.log('════════════════════════════════════════════════════════════\n');

  // 1. MongoDB URI validation & credential redaction checks
  const badPlaceholder = inspectMongoUri('mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/yatra_sahayak');
  assert.strictEqual(badPlaceholder.valid, false);
  const badUnencoded = inspectMongoUri('mongodb+srv://user:p@ssword@cluster0.abcde.mongodb.net/yatra_sahayak');
  assert.strictEqual(badUnencoded.valid, false);
  const goodAtlas = inspectMongoUri('mongodb+srv://yatra_app:StrongPass99@cluster0.abcde.mongodb.net/yatra_sahayak?retryWrites=true');
  assert.strictEqual(goodAtlas.valid, true);
  assert.strictEqual(goodAtlas.isSrv, true);
  assert.strictEqual(goodAtlas.isLocalhost, false);
  assert.strictEqual(goodAtlas.dbName, 'yatra_sahayak');
  const redacted = redactMongoUri('mongodb+srv://adminUser:SuperSecret123@cluster0.abcde.mongodb.net/yatra_sahayak');
  assert(!redacted.includes('SuperSecret123'));
  assert(redacted.includes('***:***@'));
  console.log('[PASS] 1. MongoDB URI format inspector & credential redaction verified');

  await connectDB('mongodb://127.0.0.1:27999/yatra_hardening_isolated');
  await User.deleteMany({ username: { $in: ['admin', 'staff'] } });

  const prevAdminPw = process.env.ADMIN_PASSWORD;
  const prevStaffPw = process.env.STAFF_PASSWORD;
  const prevAdminEmail = process.env.ADMIN_EMAIL;
  const prevStaffEmail = process.env.STAFF_EMAIL;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;
  const prevWeather = process.env.OPENWEATHER_API_KEY;
  const prevFest = process.env.FESTIVAL_API_KEY;

  try {
    // 2. Idempotent first-seed creates temporary accounts with mustChangePassword=true and skips .test emails
    const tempAdminPw = crypto.randomBytes(16).toString('base64url');
    const tempStaffPw = crypto.randomBytes(16).toString('base64url');
    process.env.ADMIN_PASSWORD = tempAdminPw;
    process.env.STAFF_PASSWORD = tempStaffPw;
    process.env.ADMIN_EMAIL = 'admin.local@yatrasahayak.test';
    process.env.STAFF_EMAIL = 'staff.local@yatrasahayak.test';

    await seedDefaultUsers();
    const seededAdmin = await User.findOne({ username: 'admin' });
    const seededStaff = await User.findOne({ username: 'staff' });
    assert(seededAdmin, 'Seeded admin must exist');
    assert(seededStaff, 'Seeded staff must exist');
    assert.strictEqual(seededAdmin.mustChangePassword, true);
    assert.strictEqual(seededAdmin.email, undefined, '.test email must not become a production default');
    assert.strictEqual(seededStaff.email, undefined, '.test email must not become a production default');

    // Placeholder passwords like your_secure_admin_password_here must never create accounts
    await User.deleteMany({ username: { $in: ['admin', 'staff'] } });
    process.env.ADMIN_PASSWORD = 'your_secure_admin_password_here';
    process.env.STAFF_PASSWORD = 'your_secure_staff_password_here';
    await seedDefaultUsers();
    assert.strictEqual(await User.findOne({ username: 'admin' }), null, 'Placeholder ADMIN_PASSWORD must not seed');
    assert.strictEqual(await User.findOne({ username: 'staff' }), null, 'Placeholder STAFF_PASSWORD must not seed');

    // Restore strong ephemeral passwords and seed again for login/change-password checks
    process.env.ADMIN_PASSWORD = tempAdminPw;
    process.env.STAFF_PASSWORD = tempStaffPw;
    await seedDefaultUsers();

    // Boot Express server and test login + change-password
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api`;

    const loginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: tempAdminPw })
    });
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.user.mustChangePassword, true);

    // Wrong current password rejected
    const badChangeRes = await fetch(`${base}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginJson.token}`
      },
      body: JSON.stringify({ currentPassword: 'WrongPassword1', newPassword: 'RotatedStrongPassword99!' })
    });
    assert.strictEqual(badChangeRes.status, 401);

    // Correct password update clears mustChangePassword
    const rotatedPw = 'RotatedStrongPassword99!';
    const changeRes = await fetch(`${base}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginJson.token}`
      },
      body: JSON.stringify({ currentPassword: tempAdminPw, newPassword: rotatedPw })
    });
    assert.strictEqual(changeRes.status, 200);
    const changeJson = await changeRes.json();
    assert.strictEqual(changeJson.user.mustChangePassword, false);

    // Running seedDefaultUsers() again MUST NOT reset the rotated password back to ADMIN_PASSWORD!
    await seedDefaultUsers();
    const oldPwRetry = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: tempAdminPw })
    });
    assert.strictEqual(oldPwRetry.status, 401, 'Restart seeding must NOT reset changed admin password');

    const newPwLogin = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: rotatedPw })
    });
    assert.strictEqual(newPwLogin.status, 200);
    console.log('[PASS] 2. Idempotent seeding + first-login change-password verified without resetting existing accounts');

    // 3. Missing/invalid FESTIVAL_API_KEY + empty festival cache on fresh DB cannot crash
    await Promise.all([Festival.deleteMany({}), Config.deleteMany({ key: 'festivals' })]);
    invalidateFestivalCache();

    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENWEATHER_API_KEY;
    delete process.env.FESTIVAL_API_KEY;

    const health = await fetch(`${base}/health`);
    const slotsFresh = await fetch(`${base}/slots?date=2028-11-10`);
    const calFresh = await fetch(`${base}/calendar/month?year=2028&month=11`);
    const forecast = await fetch(`${base}/crowd/forecast`);
    const chat = await fetch(`${base}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'kl 5 logo k liye morning slots available h ??' })
    });
    assert.strictEqual(health.status, 200);
    assert.strictEqual(slotsFresh.status, 200);
    assert.strictEqual(calFresh.status, 200);
    assert.strictEqual(forecast.status, 200);
    assert.strictEqual(chat.status, 200);
    const chatData = await chat.json();
    assert(chatData.reply && chatData.reply.length > 15 && chatData.grounded === true);

    const prevExtSync = process.env.FESTIVAL_EXTERNAL_SYNC;
    delete process.env.FESTIVAL_EXTERNAL_SYNC;

    // Obsolete leftover key with FESTIVAL_EXTERNAL_SYNC unset/false must make zero external calls
    process.env.FESTIVAL_API_KEY = 'obsolete_stale_festival_key';
    festivalsIntegration.resetIntegrationState();
    const festOptOutResult = await festivalsIntegration.syncFestivals({ year: 2028, force: true });
    assert.strictEqual(festOptOutResult.success, true);
    assert.strictEqual(festOptOutResult.externalApiStatus, 'DISABLED');
    assert(Array.isArray(festOptOutResult.dates) && festOptOutResult.dates.length > 0, 'Offline 2028 Mathura calendar loads even with stale obsolete key');

    delete process.env.FESTIVAL_API_KEY;
    const festMissingResult = await festivalsIntegration.syncFestivals({ year: 2028, force: true });
    assert.strictEqual(festMissingResult.success, true);
    assert(['OFFLINE VERIFIED', 'PARTIAL COVERAGE', 'REVIEW REQUIRED', 'CALCULATED'].includes(festMissingResult.status));
    assert.strictEqual(festMissingResult.externalApiStatus, 'DISABLED');
    assert(Array.isArray(festMissingResult.dates) && festMissingResult.dates.length > 0, 'Offline 2028 Mathura calendar must load without FESTIVAL_API_KEY');

    const origFetch = global.fetch;
    try {
      global.fetch = async (url, opts) => {
        if (String(url).includes('shubh.live')) {
          return { ok: false, status: 401, text: async () => JSON.stringify({ error: 'Invalid API key' }), json: async () => ({ error: 'Invalid API key' }) };
        }
        return origFetch(url, opts);
      };
      process.env.FESTIVAL_EXTERNAL_SYNC = 'true';
      process.env.FESTIVAL_API_KEY = 'invalid_test_festival_key';
      const panchangInvalid = await panchangService.syncFestivals({ year: 2028 });
      assert.strictEqual(panchangInvalid.success, false);
      assert.strictEqual(panchangInvalid.externalApiStatus, 'INVALID_KEY');
      const festInvalidResult = await festivalsIntegration.syncFestivals({ year: 2028, force: true });
      assert.strictEqual(festInvalidResult.externalApiStatus, 'INVALID_KEY');
      assert.notStrictEqual(festInvalidResult.status, 'LIVE API');
      assert(festInvalidResult.dates.length > 0, 'Invalid key must retain offline Mathura dates cleanly');
    } finally {
      global.fetch = origFetch;
      if (prevExtSync !== undefined) process.env.FESTIVAL_EXTERNAL_SYNC = prevExtSync;
      else delete process.env.FESTIVAL_EXTERNAL_SYNC;
    }

    const adminToken = (await newPwLogin.json()).token;
    const integrationsRes = await fetch(`${base}/admin/integrations`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(integrationsRes.status, 200);
    console.log('[PASS] 3. Empty festival cache + missing/invalid FESTIVAL_API_KEY & omitted optional API keys operate cleanly');

    console.log('\n════════════════════════════════════════════════════════════');
    console.log('   DEPLOYMENT & AUTH HARDENING SUITE PASSED (3/3)');
    console.log('════════════════════════════════════════════════════════════\n');
  } finally {
    if (prevAdminPw !== undefined) process.env.ADMIN_PASSWORD = prevAdminPw; else delete process.env.ADMIN_PASSWORD;
    if (prevStaffPw !== undefined) process.env.STAFF_PASSWORD = prevStaffPw; else delete process.env.STAFF_PASSWORD;
    if (prevAdminEmail !== undefined) process.env.ADMIN_EMAIL = prevAdminEmail; else delete process.env.ADMIN_EMAIL;
    if (prevStaffEmail !== undefined) process.env.STAFF_EMAIL = prevStaffEmail; else delete process.env.STAFF_EMAIL;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini; else delete process.env.GEMINI_API_KEY;
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq; else delete process.env.GROQ_API_KEY;
    if (prevWeather !== undefined) process.env.OPENWEATHER_API_KEY = prevWeather; else delete process.env.OPENWEATHER_API_KEY;
    if (prevFest !== undefined) process.env.FESTIVAL_API_KEY = prevFest; else delete process.env.FESTIVAL_API_KEY;
    await User.deleteMany({ username: { $in: ['admin', 'staff'] } }).catch(() => {});
    if (server) server.close();
    await disconnectDB();
  }
}

run().catch(err => {
  console.error('❌ Hardening test suite failed:', err);
  process.exit(1);
});
