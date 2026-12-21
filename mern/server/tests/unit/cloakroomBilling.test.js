/**
 * unit/cloakroomBilling.test.js — Deterministic pure-function tests for item validation
 * and server-authoritative cloakroom penalty calculation (integer paise & UTC boundaries).
 */

const assert = require('assert');
const {
  normalizeAndValidateBookingMembers,
  summarizeFamilyDeclaredItems
} = require('../../src/services/itemValidationService');
const {
  calculateDepositCharges,
  estimatePotentialOverstaySchedule
} = require('../../src/services/cloakroomBillingService');
const { resolveSlotDefById, getSlotTimeBounds } = require('../../src/services/slotsEngine');

module.exports = function runCloakroomBillingUnitTests() {
  console.log('[Unit Test] Running itemValidation & cloakroomBilling tests...');

  // 1. Item declaration validation & phone checkbox sync
  const validDefaultPhone = normalizeAndValidateBookingMembers([{ name: 'Asha Devi', hasPhone: true }]);
  assert.strictEqual(validDefaultPhone.valid, true);
  assert.strictEqual(validDefaultPhone.members[0].phoneCount, 1);
  assert.strictEqual(validDefaultPhone.declaredItems.phoneCount, 1);

  const zeroItems = normalizeAndValidateBookingMembers([
    { name: 'Sadhu Ji', hasPhone: false, backpackCount: 0, otherLuggageCount: 0, suitcaseCount: 0 }
  ]);
  assert.strictEqual(zeroItems.valid, true);
  assert.strictEqual(zeroItems.members[0].phoneCount, 0);

  // Disabled hasPhone with explicit positive phoneCount -> reject
  const mismatchedPhone = normalizeAndValidateBookingMembers([
    { name: 'Test', hasPhone: false, phoneCount: 1 }
  ]);
  assert.strictEqual(mismatchedPhone.valid, false);

  // Negative & fractional quantities -> reject
  assert.strictEqual(
    normalizeAndValidateBookingMembers([{ name: 'Test', hasPhone: false, backpackCount: -1 }]).valid,
    false
  );
  assert.strictEqual(
    normalizeAndValidateBookingMembers([{ name: 'Test', hasPhone: false, backpackCount: 1.5 }]).valid,
    false
  );

  // Legacy family backward-compatible defaults
  const legacySummary = summarizeFamilyDeclaredItems({
    members: [{ name: 'Legacy 1', hasPhone: true }, { name: 'Legacy 2', hasPhone: false }]
  });
  assert.deepStrictEqual(legacySummary, { phone: 1, backpack: 0, luggage: 0, suitcase: 0 });

  // 2. Boundary Tests for 1 Backpack (INR 10/interval, 10:00-11:00 IST slot, 15m grace, 15m interval)
  const deadlineMs = Date.parse('2028-05-10T11:00:00+05:30');
  const baseDeposit = {
    depositId: 'DEP-UNIT-1',
    scheduledDeadlineUtc: new Date(deadlineMs),
    status: 'active',
    policySnapshot: {
      policyVersion: 1,
      freeUntilSlotEnd: true,
      gracePeriodMinutes: 15,
      intervalMinutes: 15,
      ratesPaise: { phone: 500, backpack: 1000, luggage: 1000, suitcase: 1500 },
      maxChargeCapPaise: 50000
    },
    items: [
      { itemId: 'i1', category: 'backpack', depositedQty: 1, returnedQty: 0, pendingQty: 1, returnEvents: [] }
    ],
    extensions: [],
    waivers: [],
    payments: []
  };

  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T10:45:00+05:30')).finalPayablePaise, 0);
  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T11:14:59+05:30')).finalPayablePaise, 0);
  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T11:15:00+05:30')).finalPayablePaise, 0);
  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T11:15:01+05:30')).finalPayablePaise, 1000);
  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T11:30:00+05:30')).finalPayablePaise, 1000);
  assert.strictEqual(calculateDepositCharges(baseDeposit, Date.parse('2028-05-10T11:30:01+05:30')).finalPayablePaise, 2000);

  // 3. Acceptance Test: 10:00-11:00, Grace 15m, Collection 11:45 AM, 2 phones + 2 backpacks = INR 60 (6000 paise)
  const acceptanceDeposit = {
    ...baseDeposit,
    items: [
      { itemId: 'p1', category: 'phone', depositedQty: 2, returnedQty: 0, pendingQty: 2, returnEvents: [] },
      { itemId: 'b1', category: 'backpack', depositedQty: 2, returnedQty: 0, pendingQty: 2, returnEvents: [] }
    ]
  };
  const acceptRes = calculateDepositCharges(acceptanceDeposit, Date.parse('2028-05-10T11:45:00+05:30'));
  assert.strictEqual(acceptRes.chargeableDelayMinutes, 30);
  assert.strictEqual(acceptRes.chargeableIntervals, 2);
  assert.strictEqual(acceptRes.finalPayablePaise, 6000);

  // 4. Cap enforcement
  const cappedDeposit = {
    ...baseDeposit,
    policySnapshot: { ...baseDeposit.policySnapshot, maxChargeCapPaise: 2500 },
    items: [
      { itemId: 's1', category: 'suitcase', depositedQty: 3, returnedQty: 0, pendingQty: 3, returnEvents: [] }
    ]
  };
  const cappedRes = calculateDepositCharges(cappedDeposit, Date.parse('2028-05-10T12:00:00+05:30'));
  assert.strictEqual(cappedRes.grossChargePaise, 13500);
  assert.strictEqual(cappedRes.capApplied, true);
  assert.strictEqual(cappedRes.finalPayablePaise, 2500);

  // 5. Partial Return: returned during grace -> NOT charged for future intervals
  const partialDeposit = {
    ...baseDeposit,
    items: [
      {
        itemId: 'p1',
        category: 'phone',
        depositedQty: 1,
        returnedQty: 1,
        pendingQty: 0,
        returnEvents: [{ qty: 1, returnedAt: new Date('2028-05-10T11:10:00+05:30'), staffId: 's1' }]
      },
      {
        itemId: 's1',
        category: 'suitcase',
        depositedQty: 1,
        returnedQty: 0,
        pendingQty: 1,
        returnEvents: []
      }
    ]
  };
  const partialEval = calculateDepositCharges(partialDeposit, Date.parse('2028-05-10T11:45:00+05:30'));
  assert.strictEqual(partialEval.finalPayablePaise, 3000); // Only suitcase (2 * 1500p), phone = 0p

  // 6. Queue arrival pause + operational extensions
  const pausedDeposit = {
    ...acceptanceDeposit,
    queuePausedAt: new Date('2028-05-10T11:20:00+05:30'), // Frozen inside 1st overdue interval
    extensions: [{ minutesAdded: 5, reasonCategory: 'excessive_queue', reasonDetail: 'Long queue' }] // graceEnd moves to 11:20:00!
  };
  const pausedRes = calculateDepositCharges(pausedDeposit, Date.parse('2028-05-10T13:00:00+05:30'));
  assert.strictEqual(pausedRes.finalPayablePaise, 0); // Paused at 11:20 = extended grace end => INR 0!

  // 7. Midnight festival spillover & year boundary (2026-12-31 extended 12 AM - 1 AM -> ends 2027-01-01 01:00 IST)
  const yearEndSlotDef = resolveSlotDefById('2026-12-31', 'f_slot18'); // 12 AM - 1 AM
  assert(yearEndSlotDef && yearEndSlotDef.hour === 0);
  const yearBounds = getSlotTimeBounds('2026-12-31', yearEndSlotDef);
  assert.strictEqual(yearBounds.civilDateStr, '2027-01-01');
  const yearEndDep = {
    ...baseDeposit,
    scheduledDeadlineUtc: new Date(yearBounds.endMs)
  };
  assert.strictEqual(calculateDepositCharges(yearEndDep, Date.parse('2027-01-01T01:15:00+05:30')).finalPayablePaise, 0);
  assert.strictEqual(calculateDepositCharges(yearEndDep, Date.parse('2027-01-01T01:15:01+05:30')).finalPayablePaise, 1000);

  // 8. Preview schedule helper is explicitly marked estimate-only
  const preview = estimatePotentialOverstaySchedule({ phoneCount: 2, backpackCount: 1 });
  assert.strictEqual(preview.isEstimateOnly, true);
  assert.strictEqual(preview.perIntervalTotalPaise, 2000);

  console.log('✅ cloakroomBilling & itemValidation pure unit tests passed.');
};
