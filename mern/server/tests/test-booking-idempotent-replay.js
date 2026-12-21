/**
 * test-booking-idempotent-replay.js — Verification for Idempotent Replay (Task B).
 *
 * Verifies:
 *  (i) Two sequential requests with the same key:
 *      - Both return successful status (201 then 200 with idempotentReplay: true)
 *      - Replay returns identical bookingId and familyCode
 *      - Slot bookedCount increases exactly once by headcount
 *      - Exactly one Family document exists in DB
 *  (ii) Two concurrent requests via Promise.all with the same key:
 *      - Both return identical bookingId and familyCode
 *      - Exactly one Family document exists in DB
 *      - Slot bookedCount increases exactly once by headcount
 */

const assert = require('assert');
const { connectDB, disconnectDB } = require('../src/config/db');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');
const { getSlotDefinitions } = require('../src/services/slotsEngine');
const { createBooking, ensureSlotDocument } = require('../src/controllers/bookingController');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function runIdempotentReplayTests() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   IDEMPOTENT BOOKING REPLAY VERIFICATION TEST SUITE       ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();
  await Promise.all([Slot.deleteMany({}), Family.deleteMany({})]);

  const testDate = '2026-12-29';
  const defs = getSlotDefinitions(testDate, false);
  const slotDef = defs[0];
  const slotCode = slotDef.slotCode || slotDef.slotId;

  await ensureSlotDocument(testDate, slotDef);
  const slotBefore = await Slot.findOne({ date: testDate, slotCode });
  const initialBooked = slotBefore.bookedCount;

  // ── (i) Sequential Requests with same idempotencyKey ──────────────────────
  console.log('[Test 1] Testing two sequential requests with same idempotencyKey...');
  const seqKey = 'IDEMP_SEQ_' + Date.now();
  const seqPayload = {
    familyName: 'Sharma Parivar',
    leadPhone: '9811122233',
    accessPin: '4829',
    visitDate: testDate,
    slotCode,
    idempotencyKey: seqKey,
    members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] // headcount 3
  };

  const resSeq1 = createMockRes();
  await createBooking({ body: seqPayload }, resSeq1);

  assert.strictEqual(resSeq1.statusCode, 201, 'First request must succeed with HTTP 201');
  const bookingId1 = resSeq1.body.bookingId;
  const familyCode1 = resSeq1.body.familyCode;
  assert(bookingId1, 'First request must return bookingId');

  const resSeq2 = createMockRes();
  await createBooking({ body: seqPayload }, resSeq2);

  assert.strictEqual(resSeq2.statusCode, 200, 'Second request must return HTTP 200');
  assert.strictEqual(resSeq2.body.idempotentReplay, true, 'Second request must have idempotentReplay: true');
  assert.strictEqual(resSeq2.body.bookingId, bookingId1, 'Replayed bookingId must match original');
  assert.strictEqual(resSeq2.body.familyCode, familyCode1, 'Replayed familyCode must match original');

  const slotAfterSeq = await Slot.findOne({ date: testDate, slotCode });
  assert.strictEqual(
    slotAfterSeq.bookedCount,
    initialBooked + 3,
    `bookedCount must increase exactly once by headcount (expected: ${initialBooked + 3}, got: ${slotAfterSeq.bookedCount})`
  );

  const seqFamilies = await Family.find({ idempotencyKey: seqKey });
  assert.strictEqual(seqFamilies.length, 1, 'Exactly one Family document must exist for seqKey');
  console.log('[PASS] (i) Sequential requests: identical bookingId, bookedCount increased exactly once by headcount\n');

  // ── (ii) Concurrent Requests with same idempotencyKey ────────────────────
  console.log('[Test 2] Testing two concurrent requests via Promise.all with same idempotencyKey...');
  const conKey = 'IDEMP_CON_' + Date.now();
  const conPayload = {
    familyName: 'Verma Parivar',
    leadPhone: '9844455566',
    accessPin: '5678',
    visitDate: testDate,
    slotCode,
    idempotencyKey: conKey,
    members: [{ name: 'V1' }, { name: 'V2' }] // headcount 2
  };

  const resCon1 = createMockRes();
  const resCon2 = createMockRes();

  await Promise.all([
    createBooking({ body: conPayload }, resCon1),
    createBooking({ body: conPayload }, resCon2)
  ]);

  const validStatuses = [200, 201];
  assert(validStatuses.includes(resCon1.statusCode), `Concurrent res 1 status must be 200 or 201, got ${resCon1.statusCode}`);
  assert(validStatuses.includes(resCon2.statusCode), `Concurrent res 2 status must be 200 or 201, got ${resCon2.statusCode}`);
  assert.strictEqual(resCon1.body.bookingId, resCon2.body.bookingId, 'Both concurrent requests must return same bookingId');
  assert.strictEqual(resCon1.body.familyCode, resCon2.body.familyCode, 'Both concurrent requests must return same familyCode');

  const conFamilies = await Family.find({ idempotencyKey: conKey });
  assert.strictEqual(conFamilies.length, 1, 'Exactly one Family document must exist for conKey');

  const slotAfterCon = await Slot.findOne({ date: testDate, slotCode });
  assert.strictEqual(
    slotAfterCon.bookedCount,
    initialBooked + 3 + 2,
    `bookedCount must increase exactly once by headcount (expected: ${initialBooked + 5}, got: ${slotAfterCon.bookedCount})`
  );
  console.log('[PASS] (ii) Concurrent requests: both returned same bookingId, exactly one Family document, bookedCount increased once\n');

  console.log('════════════════════════════════════════════════════════════');
  console.log('   ALL IDEMPOTENT REPLAY TESTS PASSED SUCCESSFULLY!        ');
  console.log('════════════════════════════════════════════════════════════\n');

  await disconnectDB();
}

runIdempotentReplayTests().catch(err => {
  console.error('Fatal test error in test-booking-idempotent-replay.js:', err);
  process.exit(1);
});
