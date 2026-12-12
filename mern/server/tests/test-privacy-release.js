/**
 * test-privacy-release.js — Verification for Differential Privacy enhancements:
 * 1. Repeated calls to releaseCount in the same window return the identical value.
 * 2. Advancing to a new window (mock Date.now) causes releaseCount to resample.
 * 3. With invalid/negative epsilon (-1) and trueValue = 500, output is not always 500 (fail-closed fallback).
 * 4. Over 10,000 calls of addLaplaceNoise at epsilon = 1, mean absolute error (MAE) is between 0.85 and 1.10.
 */

const assert = require('assert');
const { addLaplaceNoise, releaseCount } = require('../src/services/privacyService');

async function runPrivacyReleaseTests() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   DIFFERENTIAL PRIVACY & WINDOWED RELEASE TEST SUITE       ');
  console.log('════════════════════════════════════════════════════════════\n');

  // ── (i) Repeated calls in the same window return identical value ──────────
  console.log('[Test 1] Testing identical output in the same release window...');
  const slotKey = 'test_slot_window_1';
  const trueVal = 420;
  const val1 = releaseCount(slotKey, trueVal, 1.0);
  const val2 = releaseCount(slotKey, trueVal, 1.0);
  const val3 = releaseCount(slotKey, trueVal, 1.0);

  assert.strictEqual(typeof val1, 'number', 'Value must be a number');
  assert.strictEqual(val1, val2, `Repeated calls in same window must be identical: ${val1} === ${val2}`);
  assert.strictEqual(val2, val3, `Repeated calls in same window must be identical: ${val2} === ${val3}`);
  console.log(`[PASS] (i) Same window repeated calls identical: ${val1}`);

  // ── (ii) A new window (mock Date.now) resamples ───────────────────────────
  console.log('\n[Test 2] Testing resampling across new time windows...');
  const origDateNow = Date.now;
  try {
    let mockTime = 1700000000000;
    Date.now = () => mockTime;

    const slotKeyResample = 'test_slot_resample';
    const initialVal = releaseCount(slotKeyResample, 1000, 1.0);

    const windowMs = parseInt(process.env.PRIVACY_RELEASE_WINDOW_MS, 10) || 300000;
    let resampled = false;

    // Sample up to 20 consecutive windows (mock Date.now) and assert that at least one value differs from the first
    for (let step = 1; step <= 20; step++) {
      mockTime += windowMs + 1000;
      const nextVal = releaseCount(slotKeyResample, 1000, 1.0);
      if (nextVal !== initialVal) {
        resampled = true;
        console.log(`[PASS] (ii) Resampled in window #${step}: initial=${initialVal}, new=${nextVal}`);
        break;
      }
    }

    assert.strictEqual(resampled, true, 'At least one value in up to 20 consecutive windows must differ from initial value');
  } finally {
    Date.now = origDateNow;
  }

  // ── (iii) Epsilon = -1 and trueValue = 500 over 1000 calls is not always 500
  console.log('\n[Test 3] Testing fail-closed guard for epsilon = -1 (not always 500)...');
  let non500Count = 0;
  for (let i = 0; i < 1000; i++) {
    const noisy = addLaplaceNoise(500, -1, 1.0);
    if (noisy !== 500) {
      non500Count++;
    }
  }

  assert(
    non500Count > 0,
    `With epsilon = -1, output must not always be 500 (fail-closed fallback to DEFAULT_EPSILON). Observed non-500 count: ${non500Count}/1000`
  );
  console.log(`[PASS] (iii) Epsilon = -1 produced ${non500Count}/1000 non-500 outputs (fallback active)`);

  // ── (iv) Over 10,000 calls at epsilon = 1, MAE is between 0.85 and 1.10 ────
  console.log('\n[Test 4] Testing Mean Absolute Error (MAE) over 10,000 draws at epsilon = 1...');
  const N = 10000;
  const targetVal = 1000; // sufficiently high to avoid clipping at zero
  let totalAbsError = 0;

  for (let i = 0; i < N; i++) {
    const noisy = addLaplaceNoise(targetVal, 1.0, 1.0);
    totalAbsError += Math.abs(noisy - targetVal);
  }

  const mae = totalAbsError / N;
  console.log(`Observed MAE across ${N} samples: ${mae.toFixed(4)}`);
  assert(
    mae >= 0.85 && mae <= 1.10,
    `Mean Absolute Error (${mae}) must be between 0.85 and 1.10 for Laplace(0, 1)`
  );
  console.log(`[PASS] (iv) MAE = ${mae.toFixed(4)} is within [0.85, 1.10]`);

  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   ALL 4 DIFFERENTIAL PRIVACY ASSERTIONS PASSED!            ');
  console.log('════════════════════════════════════════════════════════════\n');
}

runPrivacyReleaseTests().catch(err => {
  console.error('Fatal test error in test-privacy-release.js:', err);
  process.exit(1);
});
