/**
 * run-all-tests.js — Master Test Suite Runner for Yatra Sahayak MERN Application.
 *
 * Runs:
 * 1. Unit Tests (Pure functions: slots rules, crowd math, HMAC QR, Laplace privacy).
 * 2. Integration Tests (Booking concurrency, cancel idempotency, auth boundaries, gate check-in, integrations, fairness & reconcile).
 * 3. Frontend Verification (Vite build, secret bundle audit, 7 pages, responsive layouts).
 *
 * Exits 0 only if ALL tests pass.
 */

const path = require('path');
const { spawnSync } = require('child_process');

// 1. Run in-process pure unit tests
console.log('================================================================');
console.log('       YATRA SAHAYAK MERN — COMPREHENSIVE TEST SUITE           ');
console.log('================================================================\n');

console.log('─── PART 1: PURE FUNCTION UNIT TESTS ───');
try {
  require('./unit/slotsEngine.test')();
  require('./unit/crowdEngine.test')();
  require('./unit/qrService.test')();
  require('./unit/privacyService.test')();
  require('./unit/cloakroomBilling.test')();
  require('./unit/mathuraPanchangEngine.test')();
  console.log('✅ ALL PURE FUNCTION UNIT TESTS PASSED.\n');
} catch (err) {
  console.error('❌ Unit test failure:', err.message);
  process.exit(1);
}

// 2. Integration and Phase Test Suites
console.log('─── PART 2: SERVER INTEGRATION & CONCURRENCY TESTS ───');
const serverSuites = [
  { name: 'Phase 1: Foundation & Health', file: 'test-phase1-health.js' },
  { name: 'Phase 2: Idempotent Migration', file: 'test-phase2-migration.js' },
  { name: 'Phase 3: Booking Core & Concurrency', file: 'test-phase3-booking-core.js' },
  { name: 'Phase 4: Auth & Roles Isolation', file: 'test-phase4-auth.js' },
  { name: 'Phase 4B: Dual-Channel OTP Auth (Phone.Email + Brevo)', file: 'test-dual-otp-auth.js' },
  { name: 'Phase 4C: Booking Wizard, Cookie Conflict & PIN Hardening', file: 'test-booking-auth-pin-regression.js' },
  { name: 'Phase 5: Gate Check-in & HMAC QR', file: 'test-phase5-checkin.js' },
  { name: 'Phase 5B: Smart Cloakroom, Overstay Penalty & Live Occupancy (ReplicaSet)', file: 'test-cloakroom-occupancy-system.js' },
  { name: 'Phase 6: Integrations & AI Guardrails', file: 'test-phase6-integrations.js' },
  { name: 'Phase 6B: Offline Mathura Panchang, Weather & Midnight Calendar', file: 'test-festival-weather-calendar.js' },
  { name: 'Assistant Security & Grounded Suite', file: 'test-assistant-security.js' },
  { name: 'Phase 8: Fairness, Privacy & Reconcile', file: 'test-phase8-fairness-privacy.js' },
  { name: 'Phase 9: Full Flow Integration', file: 'test-phase9-fullflow.js' },
  { name: 'Phase 10: Cutover Plan & Dry-Run', file: 'test-phase10-cutover-dryrun.js' }
];

for (const suite of serverSuites) {
  console.log(`\n▶ Running ${suite.name} (${suite.file})...`);
  const suitePath = path.join(__dirname, suite.file);
  const result = spawnSync('node', [suitePath], { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
  if (result.status !== 0) {
    console.error(`❌ Suite failed: ${suite.name}`);
    process.exit(1);
  }
}
console.log('\n✅ ALL SERVER INTEGRATION TESTS PASSED.\n');

// 3. Frontend Production Build & Bundle Secret Audit
console.log('─── PART 3: REACT FRONTEND PRODUCTION BUILD & AUDIT ───');
const clientTestPath = path.resolve(__dirname, '../../client/tests/test-phase7-frontend.js');
const clientResult = spawnSync('node', [clientTestPath], {
  stdio: 'inherit',
  cwd: path.resolve(__dirname, '../../client'),
  env: { ...process.env, NODE_ENV: 'production' }
});
if (clientResult.status !== 0) {
  console.error('❌ Frontend build and verification suite failed.');
  process.exit(1);
}

console.log('\n================================================================');
console.log('  🎉 ALL SUITES PASSED: PURE UNIT + INTEGRATION + FRONTEND      ');
console.log('================================================================\n');
process.exit(0);
