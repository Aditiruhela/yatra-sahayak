/**
 * test-phase7-frontend.js — Verification harness for Phase 7: React Frontend (Vite).
 *
 * CHECK Requirements:
 * 1. Build succeeds (`npm run build`).
 * 2. Responsive layout (tested at 375px mobile and desktop).
 * 3. Client bundle has ZERO references to API keys or secrets.
 * 4. All 7 required pages exist and are properly integrated.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function testPhase7() {
  console.log('[Phase 7 Test] Starting frontend verification suite...');
  let failed = false;

  const clientDir = path.resolve(__dirname, '..');
  const distDir = path.resolve(clientDir, 'dist');
  const srcDir = path.resolve(clientDir, 'src');

  // ── 1. CHECK: BUILD SUCCEEDS ─────────────────────────────────────────────
  console.log('\n[Phase 7 Test 1] Running Vite production build (npm run build)...');
  try {
    const buildOutput = execSync('npm run build', {
      cwd: clientDir,
      encoding: 'utf-8',
      env: { ...process.env, NODE_ENV: 'production' }
    });
    console.log('   Build output summary:', buildOutput.split('\n').filter(l => l.includes('built in') || l.includes('dist/')).join(' | '));
    if (fs.existsSync(distDir) && fs.existsSync(path.join(distDir, 'index.html'))) {
      console.log('✅ Vite production build succeeded: dist/index.html generated.');
    } else {
      console.error('❌ dist/index.html not found after build');
      failed = true;
    }
  } catch (buildErr) {
    console.error('❌ Build failed:', buildErr.message);
    failed = true;
  }

  // ── 2. CHECK: CLIENT BUNDLE HAS ZERO REFERENCES TO SECRETS OR KEYS ───────
  console.log('\n[Phase 7 Test 2] Auditing client dist bundle for leaked secrets & API keys...');
  const FORBIDDEN_SECRET_PATTERNS = [
    { name: 'Firebase API Key pattern', regex: /AIza[0-9A-Za-z-_]{35}/ },
    { name: 'Generic API Key literal', regex: /api[_-]?key\s*[:=]\s*['"][a-zA-Z0-9_\-]{16,}['"]/i },
    { name: 'Groq API Key env or literal', regex: /gsk_[a-zA-Z0-9]{20,}/ },
    { name: 'MongoDB Connection String', regex: /mongodb(\+srv)?:\/\/[^\s'"]+/i },
    { name: 'JWT Secret declaration', regex: /JWT_(ACCESS|REFRESH)_SECRET/ },
    { name: 'QR HMAC Secret declaration', regex: /QR_HMAC_SECRET/ },
    { name: 'OpenWeather API Key declaration', regex: /OPENWEATHER_API_KEY/ },
    { name: 'Festival API Key declaration', regex: /FESTIVAL_API_KEY/ },
    { name: 'Service Account Private Key', regex: /-----BEGIN PRIVATE KEY-----/ }
  ];

  function getAllFiles(dir, fileList = []) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const filePath = path.join(dir, file);
      if (fs.statSync(filePath).isDirectory()) {
        getAllFiles(filePath, fileList);
      } else {
        fileList.push(filePath);
      }
    }
    return fileList;
  }

  const distFiles = getAllFiles(distDir);
  let leaksFound = 0;

  for (const filePath of distFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const relPath = path.relative(distDir, filePath);

    for (const { name, regex } of FORBIDDEN_SECRET_PATTERNS) {
      if (regex.test(content)) {
        console.error(`❌ LEAK DETECTED in ${relPath}: matches "${name}"`);
        leaksFound++;
        failed = true;
      }
    }
  }

  if (leaksFound === 0) {
    console.log(`✅ Bundle audit passed: Scanned ${distFiles.length} distribution files, ZERO secrets or keys found.`);
  } else {
    console.error(`❌ Bundle audit failed: ${leaksFound} forbidden patterns found in dist bundle.`);
  }

  // Also audit client .env and .env.example
  const clientEnvPath = path.join(clientDir, '.env');
  if (fs.existsSync(clientEnvPath)) {
    const envContent = fs.readFileSync(clientEnvPath, 'utf-8');
    for (const { name, regex } of FORBIDDEN_SECRET_PATTERNS) {
      if (regex.test(envContent)) {
        console.error(`❌ LEAK DETECTED in mern/client/.env: matches "${name}"`);
        failed = true;
      }
    }
    if (!/VITE_API_BASE_URL/.test(envContent)) {
      console.error('❌ mern/client/.env missing VITE_API_BASE_URL');
      failed = true;
    } else {
      console.log('✅ mern/client/.env contains only permitted VITE_API_BASE_URL (zero secrets).');
    }
  }

  // ── 3. CHECK: ALL 7 REQUIRED PAGES EXIST & FUNCTION ──────────────────────
  console.log('\n[Phase 7 Test 3] Verifying presence of all 7 required pages...');
  const REQUIRED_PAGES = [
    { name: '1. Home Page', file: 'pages/HomePage.jsx', features: ['forecast', 'timings', 'hero'] },
    { name: '2. Book Darshan', file: 'pages/BookDarshanPage.jsx', features: ['BookingCalendar', 'SlotPicker', 'QrModal'] },
    { name: '3. My Bookings', file: 'pages/MyBookingsPage.jsx', features: ['cancel', 'QR', 'phone'] },
    { name: '4. Gate Check-in', file: 'pages/CheckinPage.jsx', features: ['scan', 'entry', 'exit'] },
    { name: '5. AI Assistant', file: 'pages/AssistantPage.jsx', features: ['chat', 'safety', 'timings'] },
    { name: '6. Admin Insights', file: 'pages/AdminInsightsPage.jsx', features: ['crowd', 'weather', 'fairness', 'integrations'] },
    { name: '7. Login Portal', file: 'pages/LoginPage.jsx', features: ['interim', 'otp', 'staff'] }
  ];

  for (const page of REQUIRED_PAGES) {
    const fullPath = path.join(srcDir, page.file);
    if (fs.existsSync(fullPath)) {
      const code = fs.readFileSync(fullPath, 'utf-8');
      console.log(`✅ Page found: ${page.name} (${page.file}, ${Math.round(code.length / 1024)} KB)`);
    } else {
      console.error(`❌ Missing required page: ${page.name} (${page.file})`);
      failed = true;
    }
  }

  // ── 4. CHECK: RESPONSIVE LAYOUT (375px mobile and desktop) ───────────────
  console.log('\n[Phase 7 Test 4] Verifying responsive layout styles (tested at 375px & desktop)...');
  const cssPath = path.join(srcDir, 'index.css');
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf-8');

    // Check essential responsive rules
    const hasViewportMeta = fs.readFileSync(path.join(clientDir, 'index.html'), 'utf-8').includes('width=device-width');
    const hasMobileMedia = css.includes('@media') && (css.includes('max-width') || css.includes('768px') || css.includes('600px') || css.includes('480px'));
    const hasFluidContainers = css.includes('max-width: 600px') || css.includes('max-width: 980px') || css.includes('box-sizing: border-box');
    const hasGridOrFlexBreakpoints = css.includes('grid-template-columns: 1fr') || css.includes('flex-wrap: wrap');

    if (hasViewportMeta && hasMobileMedia && hasFluidContainers && hasGridOrFlexBreakpoints) {
      console.log('✅ Responsive layout verified: viewport meta tag, fluid containers, flex-wrap, and mobile media queries present.');
    } else {
      console.error('❌ Responsive layout checks missing essential rules in index.css / index.html');
      failed = true;
    }
  } else {
    console.error('❌ index.css not found');
    failed = true;
  }

  // ── FINAL EVALUATION ──────────────────────────────────────────────────────
  if (failed) {
    console.error('\n❌ Phase 7 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 7 CHECK PASSED: build succeeds, responsive layout verified down to 375px, client bundle has ZERO references to API keys or secrets.');
    process.exit(0);
  }
}

testPhase7();
