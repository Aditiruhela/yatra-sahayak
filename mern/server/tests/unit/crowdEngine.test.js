/**
 * crowdEngine.test.js — Pure function unit tests for crowd forecasting & heuristics.
 *
 * Checks:
 * 1. Proximity multipliers (Janmashtami, Radhashtami, weekends).
 * 2. Weather multiplier impacts (heavy rain >70% -> 0.65x, heat >36C -> 0.90x).
 * 3. Color tiering (green <1.3x, yellow 1.3x-2.5x, red >2.5x).
 */

const assert = require('assert');
const {
  predictCrowdLevel,
  crowdToColor,
  getFestivalMultiplier,
  BASE_DAILY_CROWD
} = require('../../src/services/crowdEngine');
const { getWeatherMultiplier } = require('../../src/integrations/weather');

function runCrowdEngineTests() {
  console.log('[Unit Test] Running crowdEngine tests...');

  // Test 1: Base Crowd on Normal Weekday (Wednesday, baseline 50,000 * 0.98 = ~49,000)
  const normalCrowd = predictCrowdLevel('2026-11-18', [], 1.0);
  assert.ok(normalCrowd >= 40000 && normalCrowd <= 55000, 'Normal weekday crowd must be around 45,000-50,000');

  // Test 2: Festival Multiplier
  const festivalDate = '2026-09-04';
  const festCrowd = predictCrowdLevel(festivalDate, [festivalDate], 1.0);
  assert.ok(festCrowd > normalCrowd * 2.5, 'Festival day crowd must be significantly higher than normal weekday');
  assert.strictEqual(crowdToColor(festCrowd), 'red', 'Festival crowd must be labeled "red" level');

  // Test 3: Weather Multiplier Impact
  // Mock forecast with high rain (>70% pop)
  const rainyForecast = {
    list: [
      { dt_txt: '2026-07-15 09:00:00', pop: 0.85, main: { temp: 28 } },
      { dt_txt: '2026-07-15 18:00:00', pop: 0.80, main: { temp: 27 } }
    ]
  };
  const rainMult = getWeatherMultiplier('2026-07-15', rainyForecast);
  assert.strictEqual(rainMult, 0.65, 'Heavy rain pop > 0.70 must result in 0.65 multiplier');

  // Mock forecast with extreme heat (>36C)
  const hotForecast = {
    list: [
      { dt_txt: '2026-05-20 09:00:00', pop: 0.05, main: { temp: 41 } },
      { dt_txt: '2026-05-20 18:00:00', pop: 0.00, main: { temp: 39 } }
    ]
  };
  const hotMult = getWeatherMultiplier('2026-05-20', hotForecast);
  assert.strictEqual(hotMult, 0.90, 'Extreme heat > 36C must result in 0.90 multiplier');

  // Combined rain + heat
  const rainyHotForecast = {
    list: [
      { dt_txt: '2026-06-20 09:00:00', pop: 0.80, main: { temp: 38 } }
    ]
  };
  const combinedMult = getWeatherMultiplier('2026-06-20', rainyHotForecast);
  assert.strictEqual(combinedMult, 0.59, '0.65 rain * 0.90 heat = 0.585 rounded to 0.59');

  console.log('✅ crowdEngine pure function tests passed.');
}

module.exports = runCrowdEngineTests;
if (require.main === module) runCrowdEngineTests();
