/**
 * unit/mathuraPanchangEngine.test.js — Pure unit tests for offline Mathura Panchang engine.
 */

const assert = require('assert');
const engine = require('../../src/services/mathuraPanchangEngine');

module.exports = function runMathuraPanchangEngineTests() {
  // 1. Mathura coordinates & horizon bounds
  assert(Math.abs(engine.MATHURA_LAT - 27.4924) < 0.01);
  assert(Math.abs(engine.MATHURA_LON - 77.6737) < 0.01);
  assert.strictEqual(engine.MIN_CALC_YEAR, 2026);
  assert.strictEqual(engine.MAX_CALC_YEAR, 2035);
  assert.strictEqual(engine.isYearSupportedOffline(2028), true);
  assert.strictEqual(engine.isYearSupportedOffline(2035), true);
  assert.strictEqual(engine.isYearSupportedOffline(2045), false);

  // 2. Out-of-horizon year returns unsupported & empty list (never fabricated)
  const unsup = engine.calculateFestivalsForYear(2045);
  assert.strictEqual(unsup.supported, false);
  assert.deepStrictEqual(unsup.festivals, []);

  // 3. Leap year 2028 key Mathura/Vaishnava calculated dates match verified Drik Panchang
  const y2028 = engine.calculateFestivalsForYear(2028);
  assert.strictEqual(y2028.supported, true);
  const find2028 = (d) => y2028.festivals.find(f => f.date === d);
  assert(find2028('2028-01-15')?.festivalNames.some(n => /Makar Sankranti/i.test(n)));
  assert(find2028('2028-03-11')?.festivalNames.some(n => /Holi/i.test(n)));
  assert(find2028('2028-04-03')?.festivalNames.some(n => /Ram Navami/i.test(n)));
  assert(find2028('2028-08-13')?.festivalNames.some(n => /Janmashtami/i.test(n)));
  assert(find2028('2028-08-27')?.festivalNames.some(n => /Radhashtami/i.test(n)));
  assert(find2028('2028-10-15')?.festivalNames.some(n => /Dhanteras/i.test(n)));
  assert(find2028('2028-10-17')?.festivalNames.some(n => /Diwali/i.test(n)));
  assert(find2028('2028-10-18')?.festivalNames.some(n => /Govardhan/i.test(n)));

  // 4. 2029 Adhik Chaitra Maas handling (Vijaya Feb 9, Papmochani Mar 10, Padmini Mar 26, Parama Apr 9, Ram Navami Apr 23)
  const y2029 = engine.calculateFestivalsForYear(2029);
  assert.strictEqual(y2029.supported, true);
  assert(y2029.festivals.find(f => f.date === '2029-02-09')?.name.includes('Vijaya Ekadashi'));
  assert(y2029.festivals.find(f => f.date === '2029-03-10')?.name.includes('Papmochani Ekadashi'));
  const padmini = y2029.festivals.find(f => f.date === '2029-03-26');
  assert(padmini && padmini.festivalNames.some(n => /Padmini/i.test(n)), 'Adhik Chaitra must yield Padmini Ekadashi');
  const parama = y2029.festivals.find(f => f.date === '2029-04-09');
  assert(parama && parama.festivalNames.some(n => /Parama/i.test(n)), 'Adhik Chaitra must yield Parama Ekadashi');
  const ramNavami2029 = y2029.festivals.find(f => f.festivalNames.some(n => /Ram Navami/i.test(n)));
  assert(ramNavami2029 && ramNavami2029.date === '2029-04-23', 'Ram Navami 2029 must occur in Shuddha Chaitra (2029-04-23)');

  // 5. Same-date multi-festival merge retains all names & strongest crowd impact
  const merged = engine.mergeSameDateItems(
    { date: '2028-11-01', name: 'Ekadashi Vrat', festivalNames: ['Ekadashi Vrat'], crowdImpact: 'observance', extendedHours: false, slotCapacity: null, needsReview: false },
    { date: '2028-11-01', name: 'Dev Deepawali', festivalNames: ['Dev Deepawali'], crowdImpact: 'major', extendedHours: true, slotCapacity: 784, needsReview: true, reviewReason: 'Boundary' }
  );
  assert.strictEqual(merged.crowdImpact, 'major');
  assert.strictEqual(merged.extendedHours, true);
  assert.strictEqual(merged.slotCapacity, 784);
  assert.strictEqual(merged.needsReview, true);
  assert.strictEqual(merged.festivalNames.length, 2);

  console.log('✓ Unit: mathuraPanchangEngine (coordinates, 2028 Drik match, 2029 Adhik Maas, multi-festival merge, 2045 cutoff) OK');
};

if (require.main === module) {
  module.exports();
}
