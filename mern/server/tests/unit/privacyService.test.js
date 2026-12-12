/**
 * privacyService.test.js — Pure function unit tests for Laplace Differential Privacy.
 *
 * Checks:
 * 1. Non-negative output guarantee (counts cannot be negative).
 * 2. Noise addition centered around true count.
 * 3. Privacy budget scaling: Variance(ε=1) > Variance(ε=5) over 500 trials.
 */

const assert = require('assert');
const { addLaplaceNoise } = require('../../src/services/privacyService');

function runPrivacyServiceTests() {
  console.log('[Unit Test] Running privacyService tests...');

  const trueValue = 500;

  // Test 1: Non-negative Output Guarantee
  for (let i = 0; i < 50; i++) {
    const noisyLowCount = addLaplaceNoise(2, 1.0, 1.0);
    assert.ok(noisyLowCount >= 0, 'Noisy count must never be negative');
  }

  // Test 2: Mean centering around true count
  let sum = 0;
  const N = 1000;
  for (let i = 0; i < N; i++) {
    sum += addLaplaceNoise(trueValue, 2.0, 1.0);
  }
  const mean = sum / N;
  assert.ok(Math.abs(mean - trueValue) < 15, `Empirical mean (${mean}) should be close to true value (${trueValue})`);

  // Test 3: Mathematical Variance Scaling (b = 1/epsilon)
  // Var(Laplace(0, b)) = 2 * b^2 = 2 / epsilon^2
  // For eps=1, b=1, Var = 2
  // For eps=5, b=0.2, Var = 0.08
  const samplesEps1 = [];
  const samplesEps5 = [];
  const TRIALS = 500;

  for (let i = 0; i < TRIALS; i++) {
    samplesEps1.push(addLaplaceNoise(trueValue, 1.0, 1.0) - trueValue);
    samplesEps5.push(addLaplaceNoise(trueValue, 5.0, 1.0) - trueValue);
  }

  const varEps1 = samplesEps1.reduce((acc, v) => acc + v * v, 0) / TRIALS;
  const varEps5 = samplesEps5.reduce((acc, v) => acc + v * v, 0) / TRIALS;

  console.log(`   Empirical Variance: Var(ε=1) = ${varEps1.toFixed(2)}, Var(ε=5) = ${varEps5.toFixed(2)}`);
  assert.ok(varEps1 > varEps5, 'Variance at ε=1 must be strictly higher than at ε=5');

  console.log('✅ privacyService pure function tests passed.');
}

module.exports = runPrivacyServiceTests;
if (require.main === module) runPrivacyServiceTests();
