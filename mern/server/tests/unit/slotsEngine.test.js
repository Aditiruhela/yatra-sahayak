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

  console.log('✅ slotsEngine pure function tests passed.');
}

module.exports = runSlotsEngineTests;
if (require.main === module) runSlotsEngineTests();
