/**
 * test-browser-ui-wizard.mjs — Real Headless Chrome E2E UI Verification
 *
 * Drives the actual compiled React app (mern/client/dist) inside headless Chrome
 * against an isolated Express + MongoMemoryServer backend (Brevo API mocked).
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
const { app } = require('../src/index.js');
const { connectDB, disconnectDB } = require('../src/config/db.js');
const Family = require('../src/models/Family.js');
const { verifyQr } = require('../src/services/qrService.js');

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

async function waitFor(fn, timeoutMs = 12000, stepMs = 150) {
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

async function runBrowserTests() {
  const browserPath = findBrowserBinary();
  if (!browserPath) {
    console.log('[SKIP] Chrome/Edge executable not found on host.');
    process.exit(0);
  }

  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   REAL HEADLESS CHROME E2E UI & COOKIE CONFLICT TEST SUITE ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();
  const origFetch = global.fetch;
  const savedBrevoKey = process.env.BREVO_API_KEY;
  const savedBrevoSender = process.env.BREVO_SENDER_EMAIL;
  process.env.BREVO_API_KEY = 'xkeysib-browser-mock-key';
  process.env.BREVO_SENDER_EMAIL = 'noreply@yatra-sahayak.org';

  let lastOtpCode = '';
  global.fetch = async (url, opts = {}) => {
    if (String(url).startsWith('https://api.brevo.com/v3/smtp/email')) {
      const parsed = JSON.parse(opts.body || '{}');
      const m = String(parsed.textContent || '').match(/\b(\d{6})\b/);
      if (m) lastOtpCode = m[1];
      return new Response(JSON.stringify({ messageId: '<chrome-e2e@brevo.test>' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return origFetch(url, opts);
  };

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const appUrl = `http://127.0.0.1:${port}`;
  console.log(`[Browser Test] Serving production Vite dist/ at ${appUrl}`);

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yatra-cdp-'));
  const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yatra-dl-'));
  const cdpPort = 19222 + Math.floor(Math.random() * 1000);
  const browserProc = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1280,800',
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
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false
    });

    // Helper for setting controlled React input values cleanly inside Chrome
    const reactSetScript = `
      window.__setReactInput = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
    `;

    // 1. Navigate to SPA
    await cdp.send('Page.navigate', { url: appUrl });
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Book Darshan');`), 12000);
    await cdp.eval(reactSetScript);

    // 2. Open Book Darshan & verify no default PIN hint or '1234' exists
    await cdp.eval(`
      const btn = [...document.querySelectorAll('button, a')].find(el => el.textContent.trim() === 'Book Darshan');
      btn.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Date & Slot');`));
    const bodyStep1 = await cdp.eval(`return document.body.innerText;`);
    assert(!bodyStep1.includes('Default: 1234'), 'Frontend must never display Default: 1234');

    // Try clicking locked Step 2 -> must stay on Step 1 & explain requirement
    await cdp.eval(`document.getElementById('booking-step-tab-2').click();`);
    const lockMsg = await waitFor(() => cdp.eval(`
      const err = document.querySelector('.error-banner');
      return err ? err.textContent : '';
    `));
    assert(lockMsg.includes('Complete Step 1') || lockMsg.includes('Select'), 'Expected clear locked-step explanation');
    const step1StillSelected = await cdp.eval(`return document.getElementById('booking-step-tab-1').getAttribute('aria-selected');`);
    assert.strictEqual(step1StillSelected, 'true', 'Locked Step 2 click must keep Step 1 active');

    // Advance calendar to next month (guaranteed future enabled dates) & pick day + slot
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#calendarNav button[aria-label="Next month"]'));`));
    await cdp.eval(`document.querySelector('#calendarNav button[aria-label="Next month"]').click();`);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#calendarGrid button.calendarDay:not([disabled])'));`));
    await cdp.eval(`document.querySelector('#calendarGrid button.calendarDay:not([disabled])').click();`);

    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('#slotCards button.slotCard:not([disabled])'));`));
    await cdp.eval(`document.querySelector('#slotCards button.slotCard:not([disabled])').click();`);

    // Move Step 1 -> Step 2 via Continue button
    await cdp.eval(`
      const nextBtn = [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Continue'));
      nextBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-2')?.getAttribute('aria-selected') === 'true';`));

    // Verify PIN starts blank (not prefilled '1234') and empty Step 2 blocks advance
    const initialPinVal = await cdp.eval(`return document.querySelector('input[placeholder*="PIN"]').value;`);
    assert.strictEqual(initialPinVal, '', 'PIN field must start blank, never prefilled with 1234');
    await cdp.eval(`document.getElementById('booking-step-tab-3').click();`);
    const step2StillSelected = await cdp.eval(`return document.getElementById('booking-step-tab-2').getAttribute('aria-selected');`);
    assert.strictEqual(step2StillSelected, 'true', 'Invalid Step 2 must prevent advancing to Step 3');

    // Fill visitor details, add 2nd visitor, verify weak PIN '1234' is blocked before personal PIN 5927
    await cdp.eval(`
      const famInput = document.querySelector('input[placeholder*="Sharma Parivar"]');
      const phoneInput = document.querySelector('input[placeholder*="9876543210"]');
      window.__setReactInput(famInput, 'Browser E2E Parivar');
      window.__setReactInput(phoneInput, '9812345670');
      const addBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Add Visitor'));
      addBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.querySelectorAll('.memberRow').length === 2;`));
    await cdp.eval(`
      const memInputs = document.querySelectorAll('.memberRow input[type="text"]');
      window.__setReactInput(memInputs[0], 'Sita Devi');
      window.__setReactInput(memInputs[1], 'Gopal Lal');
      const pinInput = document.querySelector('input[placeholder*="PIN"]');
      window.__setReactInput(pinInput, '1234');
      document.getElementById('booking-step-tab-3').click();
    `);
    const weakPinWarn = await waitFor(() => cdp.eval(`
      const b = document.querySelector('.error-banner');
      return b ? b.textContent : '';
    `));
    assert(weakPinWarn.includes('common defaults') || weakPinWarn.includes('personal'), 'Client must reject weak PIN 1234');
    assert.strictEqual(
      await cdp.eval(`return document.getElementById('booking-step-tab-2').getAttribute('aria-selected');`),
      'true',
      'Weak PIN must stay on Step 2'
    );
    await cdp.eval(`
      const pinInput = document.querySelector('input[placeholder*="PIN"]');
      window.__setReactInput(pinInput, '5927');
    `);

    // Click Previous -> Step 1, then back to Step 2 -> verify entered fields & count preserved
    await cdp.eval(`
      const prevBtn = [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Previous'));
      prevBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-1')?.getAttribute('aria-selected') === 'true';`));
    await cdp.eval(`document.getElementById('booking-step-tab-2').click();`);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-2')?.getAttribute('aria-selected') === 'true';`));
    const preservedState = await cdp.eval(`
      return {
        fam: document.querySelector('input[placeholder*="Sharma Parivar"]').value,
        phone: document.querySelector('input[placeholder*="9876543210"]').value,
        memCount: document.querySelectorAll('.memberRow').length,
        mem2: document.querySelectorAll('.memberRow input[type="text"]')[1]?.value,
        pin: document.querySelector('input[placeholder*="PIN"]').value
      };
    `);
    assert.strictEqual(preservedState.fam, 'Browser E2E Parivar');
    assert.strictEqual(preservedState.phone, '9812345670');
    assert.strictEqual(preservedState.memCount, 2);
    assert.strictEqual(preservedState.mem2, 'Gopal Lal');
    assert.strictEqual(preservedState.pin, '5927');
    console.log('[PASS] Browser 1: Stepper validation, lock feedback, Add Visitor & Previous state preservation passed');

    // Test mobile 375x812 responsiveness & Hindi localization toggle
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 2,
      mobile: true
    });
    const mobileOverflow = await cdp.eval(`
      return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
    `);
    assert(mobileOverflow.scrollWidth <= mobileOverflow.innerWidth + 1, `Mobile overflow detected: ${JSON.stringify(mobileOverflow)}`);

    await cdp.eval(`
      document.querySelector('button.lang-trigger').click();
    `);
    await waitFor(() => cdp.eval(`return Boolean([...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('हिन्दी')));`));
    await cdp.eval(`
      [...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('हिन्दी')).click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('यात्री विवरण') || document.body.innerText.includes('बुकिंग');`));
    await cdp.eval(`
      document.querySelector('button.lang-trigger').click();
    `);
    await waitFor(() => cdp.eval(`return Boolean([...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('English')));`));
    await cdp.eval(`
      [...document.querySelectorAll('.lang-menu button')].find(b => b.textContent.includes('English')).click();
    `);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false
    });
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Visitor Details');`));
    console.log('[PASS] Browser 2: Mobile 375px layout (0 horizontal overflow) & Hindi/English i18n verified');

    // Advance Step 2 -> Step 3 & verify summary + guidelines + QR confirmation
    await cdp.eval(`
      const contBtn = [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Continue to Review'));
      contBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.getElementById('booking-step-tab-3')?.getAttribute('aria-selected') === 'true';`));
    const reviewTextLower = (await cdp.eval(`return document.body.innerText;`)).toLowerCase();
    assert(reviewTextLower.includes('booking summary review'));
    assert(reviewTextLower.includes('sita devi') && reviewTextLower.includes('gopal lal'));
    assert(reviewTextLower.includes('estimated crowd level'));
    assert(reviewTextLower.includes('applicable temple entry guidelines'));

    await cdp.eval(`
      const confirmBtn = [...document.querySelectorAll('.wizard-footer button')].find(b => b.textContent.includes('Confirm Booking'));
      confirmBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Digital Darshan QR Pass is Ready') && Boolean(document.querySelector('canvas'));`));
    const guestBookedCode = await cdp.eval(`
      const m = document.body.innerText.match(/Family Code:\\s*([A-Z0-9]{6})/);
      return m ? m[1] : null;
    `);
    assert(guestBookedCode, 'Expected Family Code on Step 3 confirmation pass');
    assert(!(await cdp.eval(`return document.body.innerText.includes('5927');`)), 'Confirmed pass screen must not expose plaintext PIN');
    console.log(`[PASS] Browser 3: Guest booking confirmed (${guestBookedCode}), QR canvas rendered & PIN hidden`);

    // 4. Sign in via Email OTP in Chrome (sets real httpOnly cookie!) then use My Bookings
    await cdp.eval(`
      const loginBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Login / Sign Up'));
      loginBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Email OTP Login');`));
    await cdp.eval(`
      const emailTab = [...document.querySelectorAll('button.segmented-btn')].find(b => b.textContent.includes('Email OTP Login'));
      emailTab.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[type="email"]'));`));
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[type="email"]'), 'chrome.e2e.pilgrim@gmail.com');
      const sendBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Send Email OTP'));
      sendBtn.click();
    `);
    await waitFor(async () => Boolean(lastOtpCode) && await cdp.eval(`return Boolean(document.querySelector('input[placeholder*="123456"]'));`));
    const otpToEnter = lastOtpCode;
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder*="123456"]'), '${otpToEnter}');
      const verifyBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify Code'));
      verifyBtn.click();
    `);

    //Wait until logged in banner appears
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('chrome.e2e.pilgrim@gmail.com') || document.body.innerText.includes('Logout');`));

    // Navigate to My Bookings -> verify empty state first, then open "Find an existing booking" WITH Email OTP cookie active!
    await cdp.eval(`
      const mbNav = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'My Bookings');
      mbNav.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('No Bookings on Your Account Yet') && document.body.innerText.includes('Find an existing booking');`));
    await cdp.eval(`
      const toggleBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Find Existing Booking'));
      if (toggleBtn) toggleBtn.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('input[placeholder*="Enter your Access PIN"]'));`));
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder="e.g. 44TJ2M"]'), '${guestBookedCode}');
      window.__setReactInput(document.querySelector('input[placeholder*="Enter your Access PIN"]'), '5927');
      const findBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify & View Booking'));
      findBtn.click();
    `);

    // Verify guestBookedCode loads cleanly WITH NO Forbidden Pilgrim A vs B error despite Email OTP cookie!
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Browser E2E Parivar') && document.body.innerText.includes('View QR Pass');`));
    const mbPageText = await cdp.eval(`return document.body.innerText;`);
    assert(!mbPageText.includes('Pilgrim A cannot read Pilgrim B'), 'Internal auth text must never appear');
    assert(mbPageText.includes('Save to My Account'), 'Authenticated user should see Save to My Account for verified unlinked booking');
    console.log('[PASS] Browser 4: Real Chrome httpOnly Email OTP cookie + PIN recovery succeeded without 403 conflict');

    // Link booking to Email OTP account & click Refresh Bookings
    await cdp.eval(`
      const linkBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Save to My Account'));
      linkBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Upcoming Bookings (1)');`));
    console.log('[PASS] Browser 5: Linked booking automatically visible under Upcoming Bookings on Refresh');

    // Verify wrong PIN shows friendly error message without exposing internal auth details
    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder="e.g. 44TJ2M"]'), '${guestBookedCode}');
      window.__setReactInput(document.querySelector('input[placeholder*="Enter your Access PIN"]'), '0000');
      const findBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify & View Booking'));
      findBtn.click();
    `);
    const wrongPinText = await waitFor(() => cdp.eval(`
      const b = document.querySelector('.error-banner');
      return b ? b.textContent : '';
    `));
    assert(wrongPinText.includes('No matching booking'), 'Expected neutral error on wrong PIN');
    assert(!wrongPinText.includes('Pilgrim A'), 'Must never expose internal Pilgrim A/B auth phrasing');

    // Open View QR Pass modal in My Bookings & verify canvas + real PNG download & QR pixel decode
    await cdp.eval(`
      const viewQrBtn = [...document.querySelectorAll('button.qrBtn')].find(b => b.textContent.includes('View QR Pass'));
      viewQrBtn.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('.modal-box canvas'));`));
    const modalText = await cdp.eval(`return document.querySelector('.modal-box').innerText;`);
    assert(modalText.includes('Download QR Pass') && !modalText.includes('5927'), 'QR modal must provide Download button and hide PIN');

    // Trigger actual PNG file download from headless Chrome
    await cdp.eval(`
      const dlBtn = [...document.querySelectorAll('.modal-box button')].find(b => b.textContent.includes('Download QR Pass'));
      dlBtn.click();
    `);
    const downloadedPngPath = await waitFor(async () => {
      const files = fs.readdirSync(downloadDir).filter(f => f.endsWith('.png'));
      if (files.length === 0) return null;
      const fullPath = path.join(downloadDir, files[0]);
      const stat = fs.statSync(fullPath);
      return stat.size > 2000 ? fullPath : null;
    }, 10000, 150);

    const pngBuf = fs.readFileSync(downloadedPngPath);
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert(pngBuf.subarray(0, 8).equals(pngSig), 'Downloaded file must have valid PNG header');
    const pngWidth = pngBuf.readUInt32BE(16);
    const pngHeight = pngBuf.readUInt32BE(20);
    assert.strictEqual(pngWidth, 420, 'Downloaded Darshan Pass PNG width must be 420px');
    assert.strictEqual(pngHeight, 470, 'Downloaded Darshan Pass PNG height must be 470px');

    // Decode QR pixels directly from the downloaded PNG bytes inside headless Chrome using ZXing
    const zxingScriptPath = path.resolve(
      path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
      '../../client/node_modules/html5-qrcode/third_party/zxing-js.umd.js'
    );
    const zxingCode = fs.readFileSync(zxingScriptPath, 'utf8');
    await cdp.eval(`(0, eval)(${JSON.stringify(zxingCode)}); return Boolean(window.ZXing && window.ZXing.QRCodeReader);`);
    const decodedQrString = await cdp.eval(`
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = 'data:image/png;base64,${pngBuf.toString('base64')}';
      });
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const src = new window.ZXing.HTMLCanvasElementLuminanceSource(cv);
      const bmp = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(src));
      const res = new window.ZXing.QRCodeReader().decode(bmp);
      return res.getText();
    `);
    const hmacCheck = verifyQr(decodedQrString, false);
    assert.strictEqual(hmacCheck.valid, true, 'Decoded QR pixels from downloaded PNG must pass server HMAC verification');
    assert.strictEqual(hmacCheck.data.familyCode, guestBookedCode);
    console.log(`[PASS] Browser 6: Real PNG downloaded (${path.basename(downloadedPngPath)}, ${pngBuf.length}B, ${pngWidth}x${pngHeight}), QR pixels decoded & HMAC verified`);

    // 7. Verify legacy default PIN ('1234') requires reservation receipt proof in UI before revealing booking
    await cdp.eval(`
      const closeBtn = document.querySelector('.modal-box button[aria-label="Close modal"], .modal-box .close-btn') || [...document.querySelectorAll('.modal-box button')].find(b => b.textContent.trim().toLowerCase() === 'close');
      if (closeBtn) closeBtn.click();
    `);
    await Family.deleteMany({ familyCode: 'CHR123' });
    const legacyFutureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    await Family.create({
      familyCode: 'CHR123',
      familyName: 'Chrome Legacy Default Parivar',
      leadPhone: '9811998877',
      accessPin: '1234',
      accessPinHash: null,
      members: [{ name: 'Legacy Chrome Visitor', hasPhone: true }],
      bookings: [{
        bookingId: 'bk_chr_legacy',
        visitDate: legacyFutureDate,
        slotId: 'n_slot1',
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'migrated'
    });

    await cdp.eval(`
      window.__setReactInput(document.querySelector('input[placeholder="e.g. 44TJ2M"]'), 'CHR123');
      window.__setReactInput(document.querySelector('input[placeholder*="Enter your Access PIN"]'), '1234');
      const findBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify & View Booking'));
      findBtn.click();
    `);
    await waitFor(() => cdp.eval(`return Boolean(document.querySelector('[data-testid="legacy-proof-panel"]'));`));
    const beforeProofText = await cdp.eval(`return document.body.innerText;`);
    assert(!beforeProofText.includes('Chrome Legacy Default Parivar'), 'Legacy 1234 booking must stay hidden before extra ownership proof');

    await cdp.eval(`
      const panel = document.querySelector('[data-testid="legacy-proof-panel"]');
      const bookingInput = panel.querySelector('input[placeholder*="BK-"]');
      const dateInput = panel.querySelector('input[type="date"]');
      const nameInput = panel.querySelector('input[placeholder*="Exact visitor"]');
      const phoneInput = panel.querySelector('input[placeholder*="10-digit mobile"]');
      window.__setReactInput(phoneInput, '9811998877');
      window.__setReactInput(bookingInput, 'bk_chr_legacy');
      window.__setReactInput(dateInput, '${legacyFutureDate}');
      window.__setReactInput(nameInput, 'Legacy Chrome Visitor');
      const findBtn = [...document.querySelectorAll('button[type="submit"]')].find(b => b.textContent.includes('Verify & View Booking'));
      findBtn.click();
    `);
    await waitFor(() => cdp.eval(`return document.body.innerText.includes('Chrome Legacy Default Parivar');`));
    console.log('[PASS] Browser 7: Legacy default-PIN booking blocked until exact 5-field reservation proof verified');

    console.log('\n🎉 ALL REAL HEADLESS CHROME UI E2E TESTS PASSED!\n');
  } finally {
    if (cdp) cdp.close();
    try { browserProc.kill('SIGKILL'); } catch {}
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(downloadDir, { recursive: true, force: true }); } catch {}
    global.fetch = origFetch;
    if (savedBrevoKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = savedBrevoSender;
    server.close();
    await disconnectDB();
  }
}

runBrowserTests()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\n❌ REAL BROWSER UI E2E TEST FAILED:', err);
    process.exit(1);
  });
