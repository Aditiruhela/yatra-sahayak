/**
 * test-browser-cloakroom-ui.mjs — Real Headless Chrome E2E Verification for
 * Item Declaration Wizard, Staff Cloakroom Locker Intake, Printable Collection Receipt,
 * Partial Gate Check-in & Emergency Exit, Live Occupancy, and Admin Policy/Locker Management.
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
const User = require('../src/models/User.js');
const Family = require('../src/models/Family.js');
const Locker = require('../src/models/Locker.js');
const CloakroomDeposit = require('../src/models/CloakroomDeposit.js');
const GateMovement = require('../src/models/GateMovement.js');
const StoragePolicy = require('../src/models/StoragePolicy.js');
const { getKolkataTime, getSlotDefinitions } = require('../src/services/slotsEngine.js');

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

async function waitFor(fn, timeoutMs = 15000, stepMs = 150) {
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
  throw new Error(lastErr ? lastErr.message : `Timed out after ${timeoutMs}ms waiting for UI condition`);
}

async function runBrowserCloakroomTests() {
  const browserPath = findBrowserBinary();
  if (!browserPath) {
    console.log('[SKIP] Chrome/Edge executable not found on host.');
    process.exit(0);
  }

  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('   CHROME E2E: CLOAKROOM, ITEM DECLARATION & LIVE OCCUPANCY   ');
  console.log('══════════════════════════════════════════════════════════════\n');

  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Family.deleteMany({}),
    Locker.deleteMany({}),
    CloakroomDeposit.deleteMany({}),
    GateMovement.deleteMany({}),
    StoragePolicy.deleteMany({})
  ]);

  const adminPass = 'UiAdm1n#2026';
  const staffPass = 'UiSt4ff#2026';
  await User.create([
    { username: 'ui_admin', passwordHash: await bcrypt.hash(adminPass, 10), role: 'admin', name: 'UI Admin' },
    { username: 'ui_staff', passwordHash: await bcrypt.hash(staffPass, 10), role: 'staff', name: 'UI Sevadar' }
  ]);
  await Locker.create([
    { lockerNumber: 'U1-S01', counterLocation: 'Gate 1 Cloakroom', sizeCategory: 'small', compatibleCategories: ['phone'], maxItems: 4, status: 'available' },
    { lockerNumber: 'U1-M01', counterLocation: 'Gate 1 Cloakroom', sizeCategory: 'medium', compatibleCategories: ['phone', 'backpack', 'luggage'], maxItems: 6, status: 'available' },
    { lockerNumber: 'U3-L01', counterLocation: 'Gate 3 Cloakroom', sizeCategory: 'large', compatibleCategories: ['phone', 'backpack', 'luggage', 'suitcase'], maxItems: 10, status: 'available' }
  ]);
  const payLocker = await Locker.create({
    lockerNumber: 'U2-P01',
    counterLocation: 'Gate 2 Cloakroom',
    sizeCategory: 'medium',
    compatibleCategories: ['phone', 'backpack', 'luggage'],
    maxItems: 6,
    status: 'occupied',
    activeDepositId: 'DEP-UI-OVERDUE-1',
    assignedFamilyCode: 'UIPAYM',
    assignedBookingId: 'bk_ui_pay_1'
  });

  const { todayStr } = getKolkataTime();
  const todaySlot = getSlotDefinitions(todayStr, false)[0].slotId;
  const overdueFam = await Family.create({
    familyCode: 'UIPAYM',
    familyName: 'Overdue Payment Parivar',
    leadPhone: '9811002233',
    accessPinHash: await bcrypt.hash('4928', 10),
    members: [
      { name: 'Karan', hasPhone: true, phoneCount: 2, backpackCount: 2 }
    ],
    bookings: [{
      bookingId: 'bk_ui_pay_1',
      visitDate: todayStr,
      slotId: todaySlot,
      channel: 'online',
      status: 'confirmed',
      depositStatus: 'deposited'
    }]
  });

  // Seed overdue active deposit (deadline 45m ago, 15m grace -> 30m overdue -> 2 intervals * (2*INR5 + 2*INR10) = INR 60.00)
  await CloakroomDeposit.create({
    depositId: 'DEP-UI-OVERDUE-1',
    familyCode: 'UIPAYM',
    bookingId: 'bk_ui_pay_1',
    familyId: overdueFam._id,
    visitDate: todayStr,
    slotId: todaySlot,
    slotLabel: '10:00 AM - 11:00 AM',
    depositorNames: ['Karan'],
    depositorMemberIndices: [0],
    declaredItemsSnapshot: { phone: 2, backpack: 2, luggage: 0, suitcase: 0 },
    actualItemsSnapshot: { phone: 2, backpack: 2, luggage: 0, suitcase: 0 },
    items: [
      { itemId: 'DEP-UI-OVERDUE-1-ITM-1', category: 'phone', depositedQty: 2, returnedQty: 0, pendingQty: 2, lockerNumber: 'U2-P01', returnEvents: [] },
      { itemId: 'DEP-UI-OVERDUE-1-ITM-2', category: 'backpack', depositedQty: 2, returnedQty: 0, pendingQty: 2, lockerNumber: 'U2-P01', returnEvents: [] }
    ],
    assignedLockers: [{ lockerId: payLocker._id, lockerNumber: 'U2-P01', sizeCategory: 'medium', counterLocation: 'Gate 2 Cloakroom' }],
    staffId: 'ui_staff',
    staffName: 'UI Sevadar',
    depositedAt: new Date(Date.now() - 105 * 60 * 1000),
    scheduledDeadlineUtc: new Date(Date.now() - 40 * 60 * 1000),
    policySnapshot: {
      policyVersion: 1,
      freeUntilSlotEnd: true,
      gracePeriodMinutes: 15,
      intervalMinutes: 15,
      ratesPaise: { phone: 500, backpack: 1000, luggage: 1000, suitcase: 1500 },
      maxChargeCapPaise: 50000
    },
    collectionPinHash: await bcrypt.hash('749281', 10),
    collectionQrVersion: 1,
    status: 'active',
    paymentStatus: 'pending',
    activeBookingKey: 'bk_ui_pay_1'
  });

  await Family.create({
    familyCode: 'UIGATE',
    familyName: 'UI Gate Family',
    leadPhone: '9811001122',
    accessPinHash: await bcrypt.hash('4829', 10),
    members: [
      { name: 'Ramesh', hasPhone: true, phoneCount: 1, backpackCount: 1 },
      { name: 'Sunita', hasPhone: false, phoneCount: 0, backpackCount: 0 }
    ],
    bookings: [{
      bookingId: 'bk_ui_gate_' + Date.now(),
      visitDate: todayStr,
      slotId: todaySlot,
      channel: 'online',
      status: 'confirmed'
    }]
  });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const appUrl = `http://127.0.0.1:${port}`;
  console.log(`[Browser Test] Serving compiled dist/ at ${appUrl}`);

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yatra-clk-cdp-'));
  const cdpPort = 19333 + Math.floor(Math.random() * 1000);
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
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await res.json();
      return list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    }, 15000, 250);

    cdp = new CdpClient(targets.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 860,
      deviceScaleFactor: 1,
      mobile: false
    });

    const helperScript = `
      window.__setReactInput = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, String(val));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
    `;

    // 1. Verify Live Occupancy Panel renders on Home & Navigate to Book Darshan
    await cdp.send('Page.navigate', { url: appUrl });
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Live Temple Occupancy');`));
    await cdp.eval(helperScript);

    await cdp.eval(`
      const btn = [...document.querySelectorAll('button, a')].find(el => el.textContent.trim() === 'Book Darshan');
      btn.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#calendarNav button[aria-label="Next month"]'));`));
    await cdp.eval(`document.querySelector('#calendarNav button[aria-label="Next month"]').click();`);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#calendarGrid button.calendarDay:not([disabled])'));`));
    await cdp.eval(`document.querySelector('#calendarGrid button.calendarDay:not([disabled])').click();`);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#slotCards button.slotCard:not([disabled])'));`));
    await cdp.eval(`document.querySelector('#slotCards button.slotCard:not([disabled])').click();`);
    await cdp.eval(`
      [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Continue')).click();
    `);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-2')?.getAttribute('aria-selected') === 'true';`));

    // Verify phone checkbox sync + item declaration inputs
    await cdp.eval(`
      const cb = document.querySelector('.memberRow input[type="checkbox"]');
      const phoneInput = document.querySelector('input[aria-label="Phones for Visitor 1"]');
      if (phoneInput.value !== '1') throw new Error('Expected initial phoneCount=1');
      cb.click(); // disable Has a Phone -> phoneCount must drop to 0 & disable
    `);
    await waitFor(() => cdp.eval(`
      const phoneInput = document.querySelector('input[aria-label="Phones for Visitor 1"]');
      return phoneInput.value === '0' && phoneInput.disabled === true;
    `));
    await cdp.eval(`
      document.querySelector('.memberRow input[type="checkbox"]').click(); // re-enable -> defaults to 1
    `);
    await waitFor(() => cdp.eval(`
      const phoneInput = document.querySelector('input[aria-label="Phones for Visitor 1"]');
      return phoneInput.value === '1' && phoneInput.disabled === false;
    `));

    // Fill details & item counts (2 backpacks, 1 suitcase) -> let React flush -> Continue to Review
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="Sharma Parivar"]'), 'Chrome Cloak Parivar');
      window.__setReactInput(document.querySelector('input[placeholder*="9876543210"]'), '9811887766');
      window.__setReactInput(document.querySelector('.memberRow input[type="text"]'), 'Raghav Das');
      window.__setReactInput(document.querySelector('input[aria-label="Backpacks for Visitor 1"]'), '2');
      window.__setReactInput(document.querySelector('input[aria-label="Large suitcases for Visitor 1"]'), '1');
      window.__setReactInput(document.querySelector('input[placeholder*="PIN"]'), '5927');
    `);
    await waitFor(() => cdp.eval(`
      return document.querySelector('input[aria-label="Backpacks for Visitor 1"]').value === '2' &&
             document.querySelector('input[aria-label="Large suitcases for Visitor 1"]').value === '1';
    `));
    await cdp.eval(`
      [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Continue to Review')).click();
    `);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-3')?.getAttribute('aria-selected') === 'true';`));

    const reviewTxt = await cdp.eval(`return document.body.innerText;`);
    assert(reviewTxt.includes('Estimated Cloakroom Item Declaration') && reviewTxt.includes('Estimate Only'));
    assert(reviewTxt.includes('Phones: 1') && reviewTxt.includes('Backpacks: 2') && reviewTxt.includes('Large Suitcases: 1'));

    // Mobile 375px + Hindi switch verification
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    const mobOverflow = await cdp.eval(`return document.documentElement.scrollWidth <= window.innerWidth + 1;`);
    assert.strictEqual(mobOverflow, true, 'Mobile 375px review step must not horizontally overflow');
    await cdp.eval(`document.querySelector('button.lang-trigger').click();`);
    await waitFor(() => cdp.eval(`return Boolean([...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('हिन्दी')));`));
    await cdp.eval(`[...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('हिन्दी')).click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('क्लॉक रूम सामान');`));
    await cdp.eval(`document.querySelector('button.lang-trigger').click();`);
    await waitFor(() => cdp.eval(`return Boolean([...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('English')));`));
    await cdp.eval(`[...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('English')).click();`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Estimated Cloakroom Item Declaration');`));

    // Confirm Booking
    await cdp.eval(`
      [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Confirm Booking')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Your Digital Darshan QR Pass is Ready');`));
    const bookedCode = await cdp.eval(`
      const m = document.body.innerText.match(/Family Code:\\s*([A-Z0-9]{6})/);
      return m ? m[1] : null;
    `);
    assert(bookedCode, 'Expected Family Code after booking confirmation');
    console.log(`[PASS] Browser Cloakroom 1: Item declaration wizard, Review estimate, Mobile 375px & Hindi verified (${bookedCode})`);

    // 2. Staff Login -> Gate Partial Entry, Emergency Exit & Cloakroom Intake + Collection!
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Staff / Admin');`));
    await cdp.eval(`
      [...document.querySelectorAll('button.tab-btn')].find(b => b.textContent.includes('Staff / Admin')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="admin or staff"]'));`));
    await cdp.eval(`
      const inputs = [...document.querySelectorAll('form input')];
      window.__setReactInput(inputs[0], 'ui_staff');
      window.__setReactInput(inputs[1], '${staffPass}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelectorAll('form input')[0].value === 'ui_staff';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Staff Gate & Cloakroom Operations');`));

    // Lookup UIGATE -> uncheck member 1 -> Record partial entry -> Emergency Exit
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder="e.g. 44TJ2M"]'), 'UIGATE');
      [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Lookup Pass')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('UI Gate Family') && document.body.innerText.includes('Entry Selected');`));
    await cdp.eval(`
      const cbs = document.querySelectorAll('.bookingCard input[type="checkbox"]');
      cbs[1].click(); // keep only 1st visitor selected
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Entry Selected')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('INSIDE') && document.body.innerText.includes('NOT ARRIVED');`));
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Emergency Exit').click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('EMERGENCY EXIT');`));
    console.log('[PASS] Browser Cloakroom 2: Staff partial gate entry & non-blocked Emergency Exit verified');

    // Switch to Smart Cloakroom & Lockers tab
    await cdp.eval(`
      [...document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.includes('Smart Cloakroom')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('New Physical Deposit Intake');`));

    // Complete Full Payment, Waiver, Duplicate Block & Final Release workflow on overdue DEP-UI-OVERDUE-1
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('DEP-UI-OVERDUE-1') && /due:\\s*inr 60\\.00/i.test(document.body.innerText);`));

    // 2a. Open itemized receipt -> verify INR 20 phone + INR 40 backpack = INR 60 due -> close
    await cdp.eval(`
      const card = [...document.querySelectorAll('.bookingCard')].find(c => c.innerText.includes('DEP-UI-OVERDUE-1'));
      [...card.querySelectorAll('button')].find(b => b.textContent.trim() === 'View Receipt').click();
    `);
    await waitFor(() => cdp.eval(`
      const m = document.querySelector('.modal-box')?.innerText || '';
      return m.includes('Mobile Phone') && m.includes('INR 20.00') && m.includes('INR 40.00') && m.includes('INR 60.00');
    `));
    await cdp.eval(`[...document.querySelectorAll('.modal-box button')].find(b => b.textContent.trim() === 'Close').click();`);
    await waitFor(() => cdp.eval(`return !document.querySelector('.modal-box');`));

    // 2b. Partial Waiver INR 20.00 -> Due becomes INR 40.00
    await cdp.eval(`
      const card = [...document.querySelectorAll('.bookingCard')].find(c => c.innerText.includes('DEP-UI-OVERDUE-1'));
      [...card.querySelectorAll('button')].find(b => b.textContent.includes('Apply Waiver')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('.modal-box input[type="number"]'));`));
    await cdp.eval(`
      window.__setReactInput(document.querySelector('.modal-box input[type="number"]'), '20');
      window.__setReactInput(document.querySelector('.modal-box input[placeholder*="delay"]'), 'Queue delay concession at Gate 1');
    `);
    await waitFor(() => cdp.eval(`
      return document.querySelector('.modal-box input[type="number"]')?.value === '20' &&
             document.querySelector('.modal-box input[placeholder*="delay"]')?.value === 'Queue delay concession at Gate 1';
    `));
    await cdp.eval(`[...document.querySelectorAll('.modal-box button[type="submit"]')].find(b => b.textContent.includes('Confirm Action')).click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Waiver recorded on DEP-UI-OVERDUE-1') && /due:\\s*inr 40\\.00/i.test(document.body.innerText);`));

    // 2c. Simulated Payment INR 40.00 -> Receipt opens with DEMO / SIMULATED PAYMENT & Due INR 0.00 -> close
    await cdp.eval(`
      const card = [...document.querySelectorAll('.bookingCard')].find(c => c.innerText.includes('DEP-UI-OVERDUE-1'));
      [...card.querySelectorAll('button')].find(b => b.textContent.includes('Record Simulated Payment')).click();
    `);
    await waitFor(() => cdp.eval(`return (document.querySelector('.modal-box')?.innerText || '').includes('DEMO / SIMULATED PAYMENT');`));
    await cdp.eval(`[...document.querySelectorAll('.modal-box button[type="submit"]')].find(b => b.textContent.includes('Confirm Action')).click();`);
    await waitFor(() => cdp.eval(`
      const m = document.querySelector('.modal-box')?.innerText || '';
      return m.includes('Simulated Payment Transactions:') && m.includes('RCP-SIM-') && m.includes('INR 40.00');
    `));
    await cdp.eval(`[...document.querySelectorAll('.modal-box button')].find(b => b.textContent.trim() === 'Close').click();`);
    await waitFor(() => cdp.eval(`return !document.querySelector('.modal-box') && /due:\\s*inr 0\\.00/i.test(document.body.innerText);`));

    // 2d. Verify Duplicate Payment Prevention (UI hides pay button + API rejects duplicate with 409)
    const payDupCheck = await cdp.eval(`
      const card = [...document.querySelectorAll('.bookingCard')].find(c => c.innerText.includes('DEP-UI-OVERDUE-1'));
      const payBtnStillVisible = Boolean([...card.querySelectorAll('button')].find(b => b.textContent.includes('Record Simulated Payment')));
      return fetch('/api/cloakroom/deposits/DEP-UI-OVERDUE-1/pay-simulated', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'simulated_cash', idempotencyKey: 'dup-check-' + Date.now() })
      }).then(async r => ({ payBtnStillVisible, status: r.status, body: await r.json() }));
    `);
    assert.strictEqual(payDupCheck.payBtnStillVisible, false, 'Simulated Payment button must disappear after settlement');
    assert.strictEqual(payDupCheck.status, 409, 'Duplicate payment API request must be rejected with 409');

    // 2e. Final collection with PIN 749281 & verify locker U2-P01 releases back to available
    await cdp.eval(`
      const card = [...document.querySelectorAll('.bookingCard')].find(c => c.innerText.includes('DEP-UI-OVERDUE-1'));
      [...card.querySelectorAll('button')].find(b => b.textContent.includes('Collect / Return Items')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('6-Digit Physical Receipt Collection PIN');`));
    await cdp.eval(`window.__setReactInput(document.querySelector('.modal-box input[type="password"]'), '749281');`);
    await waitFor(() => cdp.eval(`return document.querySelector('.modal-box input[type="password"]')?.value === '749281';`));
    await cdp.eval(`[...document.querySelectorAll('.modal-box button[type="submit"]')].find(b => b.textContent.includes('Confirm Action')).click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('fully returned and lockers released') && document.body.innerText.includes('U2-P01') && /medium\\s*\\(available\\)/i.test(document.body.innerText);`));
    console.log('[PASS] Browser Cloakroom 3: Overdue charge (INR 60), partial waiver (INR 20), simulated payment (INR 40), duplicate prevention (409), PIN release & locker recovery verified');

    // Lookup bookedCode for deposit & pick U3-L01 locker -> confirm deposit -> read PIN -> collect!
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="Booking QR payload"]'), '${bookedCode}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('input[placeholder*="Booking QR payload"]')?.value === '${bookedCode}';`));
    await cdp.eval(`
      [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify Booking')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Chrome Cloak Parivar') && Boolean([...document.querySelectorAll('button.locker-tile')].find(b => b.textContent.includes('U3-L01')));`));
    await cdp.eval(`
      [...document.querySelectorAll('button.locker-tile')].find(b => b.textContent.includes('U3-L01')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean([...document.querySelectorAll('button.locker-tile.selected')].find(b => b.textContent.includes('U3-L01')));`));
    await cdp.eval(`
      [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Confirm Deposit')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Cloakroom Deposit & Settlement Receipt') && Boolean(document.querySelector('.modal-box canvas'));`));
    const receiptData = await cdp.eval(`
      const txt = document.querySelector('.modal-box').innerText;
      const pinMatch = txt.match(/One-Time Collection PIN:\\s*(\\d{6})/);
      const depMatch = txt.match(/(DEP-[A-Z0-9-]+)/);
      return { pin: pinMatch ? pinMatch[1] : null, depId: depMatch ? depMatch[1] : null };
    `);
    assert(receiptData.pin && receiptData.depId, 'Printable deposit receipt must show Deposit ID & one-time 6-digit PIN');

    // Close receipt modal & collect items using the PIN
    await cdp.eval(`
      [...document.querySelectorAll('.modal-box button')].find(b => b.textContent.trim() === 'Close').click();
    `);
    await waitFor(() => cdp.eval(`return !document.querySelector('.modal-box');`));
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Collect / Return Items')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('6-Digit Physical Receipt Collection PIN');`));
    await cdp.eval(`
      window.__setReactInput(document.querySelector('.modal-box input[type="password"]'), '${receiptData.pin}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('.modal-box input[type="password"]')?.value === '${receiptData.pin}';`));
    await cdp.eval(`
      [...document.querySelectorAll('.modal-box button[type="submit"]')].find(b => b.textContent.includes('Confirm Action')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('fully returned and lockers released');`));
    console.log(`[PASS] Browser Cloakroom 3B: Locker allocation, printable Collection QR/PIN receipt & PIN collection passed (${receiptData.depId})`);

    // 3. Logout -> Admin Login -> Admin Insights Analytics, Policy Update & Locker Creation
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Logout')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Login / Sign Up');`));
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Staff / Admin');`));
    await cdp.eval(`
      [...document.querySelectorAll('button.tab-btn')].find(b => b.textContent.includes('Staff / Admin')).click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="admin or staff"]'));`));
    await cdp.eval(`
      const inputs = [...document.querySelectorAll('form input')];
      window.__setReactInput(inputs[0], 'ui_admin');
      window.__setReactInput(inputs[1], '${adminPass}');
    `);
    await waitFor(() => cdp.eval(`return document.querySelectorAll('form input')[0].value === 'ui_admin';`));
    await cdp.eval(`document.querySelector('form button[type="submit"]').click();`);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Smart Cloakroom & Settlement Analytics');`));

    // Add a new locker ADMN-01 and update policy to Version 2
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="Locker #"]'), 'ADMN-01');
    `);
    await waitFor(() => cdp.eval(`return document.querySelector('input[placeholder*="Locker #"]')?.value === 'ADMN-01';`));
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Locker').click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('ADMN-01');`));
    await cdp.eval(`
      [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Save Policy')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Version 2');`));
    const adminText = await cdp.eval(`return document.body.innerText;`);
    assert(adminText.includes('INR 40.00'), 'Admin analytics must display Simulated Collected INR 40.00');
    assert(adminText.includes('INR 20.00'), 'Admin analytics must display Total Waived INR 20.00');
    assert(adminText.includes('RCP-SIM-') && adminText.includes('UIPAYM'), 'Admin analytics must list recent simulated payment receipt');
    assert(
      adminText.includes('CLOAKROOM_WAIVER_APPLIED') &&
      adminText.includes('CLOAKROOM_SIMULATED_PAYMENT') &&
      adminText.includes('CLOAKROOM_FULL_RELEASE'),
      'Admin Staff & Audit Trail must record waiver, simulated payment and final release events'
    );
    console.log('[PASS] Browser Cloakroom 4: Admin analytics (collected INR 40, waived INR 20, audit trail), locker creation & live policy update verified');

    console.log('\n🎉 ALL HEADLESS CHROME CLOAKROOM & OCCUPANCY E2E TESTS PASSED!\n');
  } finally {
    if (cdp) cdp.close();
    try { browserProc.kill('SIGKILL'); } catch {}
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    server.close();
    await disconnectDB();
  }
}

runBrowserCloakroomTests()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\n❌ CHROME CLOAKROOM E2E TEST FAILED:', err);
    process.exit(1);
  });
