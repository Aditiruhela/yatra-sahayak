/**
 * test-booking-rollback.js — Verification for Post-Reservation Rollback Audit.
 *
 * Requirements:
 * 1. Force the post-reservation step (Family.create / document creation) to fail after Slot.findOneAndUpdate succeeds.
 * 2. Assert bookedCount equals its value before the request (compensating release executed).
 * 3. Assert no orphan family/booking record exists in the database.
 */

const assert = require('assert');
const { connectDB, disconnectDB } = require('../src/config/db');
const { createBooking } = require('../src/controllers/bookingController');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');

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

async function runBookingRollbackTests() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   BOOKING POST-RESERVATION ROLLBACK VERIFICATION SUITE    ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();

  const testDate = '2028-11-25';
  const testSlotCode = 'n_slot1';
  const initialBookedCount = 10;

  try {
    // ── Setup: Seed test slot ────────────────────────────────────────────────
    await Slot.deleteMany({ date: testDate });
    await Family.deleteMany({ 'bookings.visitDate': testDate });

    await Slot.findOneAndUpdate(
      { date: testDate, slotCode: testSlotCode },
      {
        $set: {
          slotId: testSlotCode,
          slotKey: `${testDate}_${testSlotCode}`,
          capacity: 370,
          bookedCount: initialBookedCount,
          counterBookedCount: 0,
          isFestival: false,
          hour: 5,
          label: '5 AM - 6 AM'
        }
      },
      { upsert: true, new: true }
    );

    // ── SCENARIO 1: Force failure via duplicate idempotencyKey ──────────────
    console.log('[Scenario 1] Testing rollback when Family.create fails on duplicate idempotencyKey...');
    const duplicateKey = 'IDEMP_TEST_COLLISION_001';

    // Seed existing family with duplicateKey
    await Family.create({
      familyCode: 'EXIST1',
      familyName: 'Existing Family',
      leadPhone: '9876543210',
      accessPin: '1234',
      idempotencyKey: duplicateKey,
      members: [{ name: 'Existing Member' }],
      bookings: []
    });

    const mockReq1 = {
      body: {
        familyName: 'Orphan Attempt Parivar A',
        leadPhone: '9123456780',
        accessPin: '4829',
        visitDate: testDate,
        slotCode: testSlotCode,
        idempotencyKey: duplicateKey,
        members: [
          { name: 'Member 1' },
          { name: 'Member 2' },
          { name: 'Member 3' },
          { name: 'Member 4' }
        ]
      }
    };
    const mockRes1 = createMockRes();

    await createBooking(mockReq1, mockRes1);

    console.log(`Received status code from idempotent booking: ${mockRes1.statusCode}`);
    // Task B.5: Duplicate idempotencyKey now returns HTTP 200 with idempotentReplay: true
    assert.strictEqual(mockRes1.statusCode, 200, 'Expected HTTP 200 on idempotent replay');
    assert.strictEqual(mockRes1.body?.idempotentReplay, true, 'Expected idempotentReplay: true on duplicate idempotencyKey');

    // Verify slot bookedCount unchanged from initial value
    const slotAfter1 = await Slot.findOne({ date: testDate, slotCode: testSlotCode });
    assert.strictEqual(
      slotAfter1.bookedCount,
      initialBookedCount,
      `bookedCount (${slotAfter1.bookedCount}) must equal initial value (${initialBookedCount}) after rollback`
    );

    // Verify no orphan family was created
    const orphanFamily1 = await Family.findOne({ familyName: 'Orphan Attempt Parivar A' });
    assert.strictEqual(orphanFamily1, null, 'No orphan family document must exist');
    console.log(`[PASS] Scenario 1: bookedCount preserved at ${slotAfter1.bookedCount}, zero orphan records.\n`);

    // ── SCENARIO 2: Force failure via injected post-reservation error ───────
    console.log('[Scenario 2] Testing rollback when Family.create throws simulated database failure...');
    const origFamilyCreate = Family.create;
    Family.create = async function () {
      throw new Error('SIMULATED_DB_WRITE_FAILURE: Disk I/O or network failure during family creation');
    };

    try {
      const mockReq2 = {
        body: {
          familyName: 'Orphan Attempt Parivar B',
          leadPhone: '9123456781',
          accessPin: '4829',
          visitDate: testDate,
          slotCode: testSlotCode,
          members: [
            { name: 'Devotee X' },
            { name: 'Devotee Y' },
            { name: 'Devotee Z' }
          ]
        }
      };
      const mockRes2 = createMockRes();

      await createBooking(mockReq2, mockRes2);

      console.log(`Received status code from simulated failure: ${mockRes2.statusCode}`);
      assert.strictEqual(mockRes2.statusCode, 500, 'Expected HTTP 500 when simulated DB write fails');

      const slotAfter2 = await Slot.findOne({ date: testDate, slotCode: testSlotCode });
      assert.strictEqual(
        slotAfter2.bookedCount,
        initialBookedCount,
        `bookedCount (${slotAfter2.bookedCount}) must equal initial value (${initialBookedCount}) after compensating release`
      );

      const orphanFamily2 = await Family.findOne({ familyName: 'Orphan Attempt Parivar B' });
      assert.strictEqual(orphanFamily2, null, 'No orphan family document must exist for Parivar B');
      console.log(`[PASS] Scenario 2: bookedCount preserved at ${slotAfter2.bookedCount}, zero orphan records.\n`);
    } finally {
      Family.create = origFamilyCreate;
    }

    console.log('════════════════════════════════════════════════════════════');
    console.log('   ALL BOOKING ROLLBACK ASSERTIONS PASSED SUCCESSFULLY!    ');
    console.log('════════════════════════════════════════════════════════════\n');
  } finally {
    // Cleanup test data
    try {
      await Slot.deleteMany({ date: testDate });
      await Family.deleteMany({ familyCode: 'EXIST1' });
      await Family.deleteMany({ 'bookings.visitDate': testDate });
      await disconnectDB();
    } catch (_) {}
  }
}

runBookingRollbackTests()
  .then(() => {
    process.exit(0);
  })
  .catch(err => {
    console.error('Fatal test error in test-booking-rollback.js:', err);
    process.exit(1);
  });
