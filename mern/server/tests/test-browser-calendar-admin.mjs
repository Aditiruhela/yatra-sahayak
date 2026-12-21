/**
 * test-browser-calendar-admin.mjs — Real Headless Chrome Verification for
 * Offline Mathura Panchang Calendar UI & Admin Truthful Status / Review Workflow.
 *
 * Drives the compiled React bundle (mern/client/dist) against Express + MongoMemoryServer.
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
const bcrypt = require('bcryptjs');
const { app } = require('../src/index.js');
const { connectDB, disconnectDB } = require('../src/config/db.js');
const Festival = require('../src/models/Festival.js');
const Config = require('../src/models/Config.js');
const WeatherCache = require('../src/models/WeatherCache.js');
const User = require('../src/models/User.js');
const festivalsIntegration = require('../src/integrations/festivals.js');
const { invalidateFestivalCache } = require('../src/services/slotsEngine.js');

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

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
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
      }
    });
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

async function waitFor(fn, timeoutMs = 14000, stepMs = 150) {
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

async function run() {
  const browserPath = findBrowserBinary();
  if (!browserPath) {
    console.log('[SKIP] Chrome/Edge executable not found.');
    process.exit(0);
  }

  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   HEADLESS CHROME E2E: CALENDAR UI & ADMIN REVIEW WORKFLOW ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();
  await Promise.all([Festival.deleteMany({}), Config.deleteMany({}), WeatherCache.deleteMany({}), User.deleteMany({})]);
  invalidateFestivalCache();

  const origFetch = global.fetch;
  const savedFestKey = process.env.FESTIVAL_API_KEY;
  const savedExtSync = process.env.FESTIVAL_EXTERNAL_SYNC;
  // Simulate an obsolete leftover key in env WITHOUT FESTIVAL_EXTERNAL_SYNC=true -> zero external calls must fire
  process.env.FESTIVAL_API_KEY = 'obsolete_leftover_key_never_called';
  delete process.env.FESTIVAL_EXTERNAL_SYNC;
  festivalsIntegration.resetIntegrationState();

  // Seed isolated Admin
  const adminPass = 'CalAdmin!2026';
  await User.create({
    username: 'cal_admin',
    passwordHash: await bcrypt.hash(adminPass, 10),
    role: 'admin',
    name: 'Calendar Admin',
    authProviders: ['local']
  });

  // Mock external APIs to confirm zero external calls when disabled, and HTTP 401 when enabled with invalid key
  let shubhApiCalls = 0;
  global.fetch = async (url, opts) => {
    if (String(url).includes('shubh.live')) {
      shubhApiCalls++;
      return new Response(JSON.stringify({ error: 'Invalid API key' }), { status: 401 });
    }
    return origFetch(url, opts);
  };

  await festivalsIntegration.syncCurrentAndUpcomingYears({ force: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const appUrl = `http://127.0.0.1:${port}`;
  console.log(`[Calendar Browser E2E] Serving compiled dist/ at ${appUrl}`);

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yatra-cal-cdp-'));
  const cdpPort = 19522 + Math.floor(Math.random() * 900);
  const browserProc = spawn(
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

  let cdp = null;
  try {
    const targets = await waitFor(async () => {
      const res = await origFetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await res.json();
      return list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    }, 15000, 250);

    cdp = new CdpClient(targets.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const pageErrors = [];
    cdp.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(msg.params?.exceptionDetails?.text || 'Runtime exception');
      }
    });

    await cdp.send('Page.navigate', { url: `${appUrl}/` });
    await waitFor(() => cdp.eval(`return document.body && document.body.innerText.includes('Book Darshan');`));

    // 1. Verify BookingCalendar offline verified badge, Hindi language switch & 375px responsiveness on Book Darshan
    await cdp.eval(`
      [...document.querySelectorAll('a,button')].find(el => el.textContent.includes('Book Darshan')).click();
    `);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('Offline Verified') && document.querySelectorAll('button.calendarDay').length >= 28;
    `));
    await cdp.eval(`
      document.querySelector('button[aria-label="Select display language"]')?.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('.lang-menu'));`));
    await cdp.eval(`
      [...document.querySelectorAll('.lang-option')].find(o => o.textContent.includes('हिन्दी'))?.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('शांति दर्शन');`));
    await cdp.eval(`
      document.querySelector('button[aria-label="Select display language"]')?.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('.lang-menu'));`));
    await cdp.eval(`
      [...document.querySelectorAll('.lang-option')].find(o => o.textContent.includes('English'))?.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Shanti Darshan');`));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    const mobileOverflow = await cdp.eval(`return document.documentElement.scrollWidth > document.documentElement.clientWidth;`);
    assert.strictEqual(mobileOverflow, false, 'BookingCalendar at 375px must have zero horizontal overflow');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
    assert.strictEqual(shubhApiCalls, 0, 'BookingCalendar browsing offline must trigger zero ShubhAI API calls');
    console.log('[PASS] 1. Book Darshan BookingCalendar renders Offline Verified, EN/HI toggle & 375px responsive layout with 0 external calls');

    // 2. Sign in as Admin & verify Admin Insights Integrations Health + 2029 Review/Approve workflow
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up'))?.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Staff / Admin');`));
    await cdp.eval(`
      [...document.querySelectorAll('button.tab-btn')].find(b => b.textContent.includes('Staff / Admin')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="admin or staff"]'));`));
    await cdp.eval(`
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const inputs = [...document.querySelectorAll('form input')];
      setter.call(inputs[0], 'cal_admin');
      inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(inputs[1], '${adminPass}');
      inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
    `);
    await waitFor(() => cdp.eval(`return document.querySelectorAll('form input')[0]?.value === 'cal_admin';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('Admin Insights Dashboard') &&
        t.includes('Integrations Health Monitor') &&
        t.includes('OFFLINE VERIFIED') &&
        t.includes('External API: DISABLED');
    `));
    console.log('[PASS] 2. Admin Insights Dashboard displays truthful OFFLINE VERIFIED & External API: DISABLED');

    // 3. Switch Festival year selector to 2029 -> verify REVIEW REQUIRED -> Approve All Pending -> OFFLINE VERIFIED
    await cdp.eval(`
      const sel = document.querySelector('select[aria-label="Festival year"]');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '2029');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('REVIEW REQUIRED') && t.includes('Approve All Pending (2029)');
    `));
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Approve All Pending (2029)')).click();
    `);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('Approved all calculated festival dates for 2029') &&
        t.includes('PARTIAL COVERAGE') &&
        !t.includes('Approve All Pending (2029)');
    `));
    console.log('[PASS] 3. Admin Festival Calendar Manager transitions 2029 from REVIEW REQUIRED -> PARTIAL COVERAGE');

    // 4. Explicitly opt in external sync with invalid FESTIVAL_API_KEY -> trigger Sync -> verify honest warning without fake LIVE status
    process.env.FESTIVAL_EXTERNAL_SYNC = 'true';
    process.env.FESTIVAL_API_KEY = 'bad_browser_sync_key';
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Sync 2029 Calendar')).click();
    `);
    await waitFor(() => cdp.eval(`
      const t = document.body.innerText;
      return t.includes('INVALID_KEY') && t.includes('PARTIAL COVERAGE') && !t.includes('LIVE API');
    `));
    assert.strictEqual(shubhApiCalls, 1, 'Sync with invalid key makes 1 diagnostic probe');
    assert.strictEqual(pageErrors.length, 0, `Unexpected browser runtime errors: ${pageErrors.join('; ')}`);
    console.log('[PASS] 4. Invalid key surfaces honest INVALID_KEY diagnostic warning while preserving offline status');

    console.log('\n════════════════════════════════════════════════════════════');
    console.log('   HEADLESS CHROME CALENDAR & ADMIN SUITE PASSED (4/4)      ');
    console.log('════════════════════════════════════════════════════════════\n');
  } finally {
    if (cdp) cdp.close();
    try { browserProc.kill('SIGKILL'); } catch {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    global.fetch = origFetch;
    if (savedFestKey !== undefined) process.env.FESTIVAL_API_KEY = savedFestKey; else delete process.env.FESTIVAL_API_KEY;
    if (savedExtSync !== undefined) process.env.FESTIVAL_EXTERNAL_SYNC = savedExtSync; else delete process.env.FESTIVAL_EXTERNAL_SYNC;
    server.close();
    await disconnectDB();
  }
}

run().catch(err => {
  console.error('❌ Headless browser calendar/admin test failed:', err);
  process.exit(1);
});
