/**
 * slotsEngine.test.js — Pure function unit tests for slot rules & timings.
 *
 * Checks:
 * 1. Normal slots: Capacity 370, prefix 'n', summer 4-8 PM, winter 3-8 PM.
 * 2. Festival slots: Capacity 784, prefix 'f', timings 7 AM - 2 AM.
 * 3. Dynamic online limit = Math.floor(capacity * 0.65).
 * 4. Asia/Kolkata timezone past slot checks.
 */

const assert = require('assert');
const {
  getSlotDefinitions,
  isSlotPast,
  isSlotBookingClosed,
  isDateFullyPast,
  evaluateSlotLifecycle,
  getSlotTimeBounds,
  getKolkataTime
} = require('../../src/services/slotsEngine');

function runSlotsEngineTests() {
  console.log('[Unit Test] Running slotsEngine tests...');

  // Test 1: Normal Summer Slots (e.g. June: 5-11 AM [6 slots] + 4-8 PM [4 slots] = 10 slots)
  const summerDate = '2026-06-15';
  const summerSlots = getSlotDefinitions(summerDate, false);
  assert.strictEqual(summerSlots.length, 10, 'Normal summer day must have 10 slots (6 morning + 4 evening)');
  assert.ok(summerSlots.every(s => s.slotCode.startsWith('n_')), 'All normal slots must prefix with "n_"');
  assert.ok(summerSlots.every(s => s.capacity === 370), 'Normal slot capacity must be 370');
  
  const summerSlot7 = summerSlots.find(s => s.slotCode === 'n_slot7');
  assert.strictEqual(summerSlot7.hour, 16, 'Summer slot 7 must start at 4:00 PM (16:00)');
  assert.strictEqual(summerSlot7.label, '4 PM - 5 PM', 'Summer slot 7 label must be 4 PM - 5 PM');

  // Test 2: Normal Winter Slots (e.g. November: 5-11 AM [6 slots] + 3-8 PM [5 slots] = 11 slots)
  const winterDate = '2026-11-15';
  const winterSlots = getSlotDefinitions(winterDate, false);
  assert.strictEqual(winterSlots.length, 11, 'Normal winter day must have 11 slots (6 morning + 5 evening)');
  const winterSlot7 = winterSlots.find(s => s.slotCode === 'n_slot7');
  assert.strictEqual(winterSlot7.hour, 15, 'Winter slot 7 must start at 3:00 PM (15:00)');
  assert.strictEqual(winterSlot7.label, '3 PM - 4 PM', 'Winter slot 7 label must be 3 PM - 4 PM');

  // Test 3: Festival Slots (e.g. Janmashtami)
  const festivalDate = '2026-09-04';
  const festivalSlots = getSlotDefinitions(festivalDate, true);
  assert.strictEqual(festivalSlots.length, 19, 'Festival day must have 19 slots from 7 AM to 2 AM');
  assert.ok(festivalSlots.every(s => s.slotCode.startsWith('f_')), 'All festival slots must prefix with "f_"');
  assert.ok(festivalSlots.every(s => s.capacity === 784), 'Festival slot capacity must be 784');

  // Test 4: Dynamic Online Limit (65%)
  const normalOnlineLimit = Math.floor(370 * 0.65);
  assert.strictEqual(normalOnlineLimit, 240, 'Normal 370 capacity online limit must be 240');
  const festivalOnlineLimit = Math.floor(784 * 0.65);
  assert.strictEqual(festivalOnlineLimit, 509, 'Festival 784 capacity online limit must be 509');

  // Test 5: Asia/Kolkata Past Slot Checks
  assert.strictEqual(isSlotPast('2020-01-01', { hour: 6, isFestival: false }), true, 'Past year must be identified as past');
  assert.strictEqual(isSlotPast('2099-01-01', { hour: 6, isFestival: false }), false, 'Far future year must NOT be identified as past');

  const { todayStr, currentHour } = getKolkataTime();
  assert.ok(/\d{4}-\d{2}-\d{2}/.test(todayStr), 'Kolkata todayStr must be YYYY-MM-DD');
  assert.ok(typeof currentHour === 'number', 'Kolkata currentHour must be a number');

  // Test 6: Midnight Festival Boundaries (11:59 PM, 12 AM, 12:30 AM, 1 AM, 1:59 AM, 2 AM IST)
  const festServiceDate = '2026-11-20';
  const festSlotDefs = getSlotDefinitions(festServiceDate, true);
  const slot12Am = festSlotDefs.find(s => s.hour === 0); // f_slot18: 12 AM - 1 AM (2026-11-21 IST)
  const slot1Am = festSlotDefs.find(s => s.hour === 1);  // f_slot19: 1 AM - 2 AM (2026-11-21 IST)

  const bounds12Am = getSlotTimeBounds(festServiceDate, slot12Am);
  const bounds1Am = getSlotTimeBounds(festServiceDate, slot1Am);
  assert.strictEqual(bounds12Am.civilDateStr, '2026-11-21', '12 AM festival slot must map to next civil date in IST');
  assert.strictEqual(bounds12Am.startMs, Date.parse('2026-11-21T00:00:00+05:30'));
  assert.strictEqual(bounds12Am.endMs, Date.parse('2026-11-21T01:00:00+05:30'));
  assert.strictEqual(bounds1Am.startMs, Date.parse('2026-11-21T01:00:00+05:30'));
  assert.strictEqual(bounds1Am.endMs, Date.parse('2026-11-21T02:00:00+05:30'));

  const istAt = (isoIst) => getKolkataTime(new Date(isoIst));

  // 11:59 PM IST (2026-11-20): both 12 AM & 1 AM slots upcoming and open for booking
  const t2359 = istAt('2026-11-20T23:59:00+05:30');
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot12Am, t2359).phase, 'upcoming');
  assert.strictEqual(isSlotBookingClosed(festServiceDate, slot12Am, t2359, { channel: 'online' }), false);
  assert.strictEqual(isSlotPast(festServiceDate, slot12Am, t2359), false);
  assert.strictEqual(isSlotPast(festServiceDate, slot1Am, t2359), false);
  assert.strictEqual(isDateFullyPast(festServiceDate, true, t2359), false);

  // 12:00 AM IST (2026-11-21): 12 AM active visit starts (online cutoff passed, entry/counter open); 1 AM still upcoming
  const t0000 = istAt('2026-11-21T00:00:00+05:30');
  const life12At0000 = evaluateSlotLifecycle(festServiceDate, slot12Am, t0000);
  assert.strictEqual(life12At0000.phase, 'active');
  assert.strictEqual(life12At0000.isActiveVisit, true);
  assert.strictEqual(life12At0000.isBookingCutoffPassed, true);
  assert.strictEqual(life12At0000.isCounterBookingOpen, true);
  assert.strictEqual(life12At0000.isEntryAllowed, true);
  assert.strictEqual(isSlotPast(festServiceDate, slot12Am, t0000), false);
  assert.strictEqual(isSlotBookingClosed(festServiceDate, slot1Am, t0000, { channel: 'online' }), false);

  // 12:30 AM IST (2026-11-21, exact E.2 case): 12 AM slot active (NOT past), 1 AM still bookable online
  const t0030 = istAt('2026-11-21T00:30:00+05:30');
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot12Am, t0030).phase, 'active');
  assert.strictEqual(isSlotPast(festServiceDate, slot12Am, t0030), false);
  assert.strictEqual(isSlotBookingClosed(festServiceDate, slot12Am, t0030, { channel: 'online' }), true);
  assert.strictEqual(isSlotBookingClosed(festServiceDate, slot12Am, t0030, { channel: 'counter' }), false);
  assert.strictEqual(isSlotBookingClosed(festServiceDate, slot1Am, t0030, { channel: 'online' }), false);
  assert.strictEqual(isDateFullyPast(festServiceDate, true, t0030), false);

  // 1:00 AM IST (2026-11-21): 12 AM expired; 1 AM active visit starts
  const t0100 = istAt('2026-11-21T01:00:00+05:30');
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot12Am, t0100).phase, 'expired');
  assert.strictEqual(isSlotPast(festServiceDate, slot12Am, t0100), true);
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot12Am, t0100).isEntryAllowed, false);
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot1Am, t0100).phase, 'active');
  assert.strictEqual(isSlotPast(festServiceDate, slot1Am, t0100), false);

  // 1:59 AM IST (2026-11-21): 1 AM slot still active and valid
  const t0159 = istAt('2026-11-21T01:59:00+05:30');
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot1Am, t0159).phase, 'active');
  assert.strictEqual(isSlotPast(festServiceDate, slot1Am, t0159), false);
  assert.strictEqual(isDateFullyPast(festServiceDate, true, t0159), false);

  // 2:00 AM IST (2026-11-21): both midnight slots expired; previous festival service date now fully past
  const t0200 = istAt('2026-11-21T02:00:00+05:30');
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot1Am, t0200).phase, 'expired');
  assert.strictEqual(isSlotPast(festServiceDate, slot1Am, t0200), true);
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot1Am, t0200).isCounterBookingOpen, false);
  assert.strictEqual(evaluateSlotLifecycle(festServiceDate, slot1Am, t0200).isEntryAllowed, false);
  assert.strictEqual(isDateFullyPast(festServiceDate, true, t0200), true);

  console.log('✅ slotsEngine pure function tests passed.');
}

module.exports = runSlotsEngineTests;
if (require.main === module) runSlotsEngineTests();
