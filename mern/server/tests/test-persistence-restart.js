/**
 * Database Persistence & Server Restart Verification Test
 *
 * Verifies:
 *  1. Data survives across full disconnection and reconnection (server restart)
 *     using the persistent MongoDB on port 27017.
 *  2. Book 3 people -> record slot balance -> restart -> reopen booking -> slot balance matches.
 *  3. In normal/production mode, if MongoDB is unavailable, startup throws fatal error
 *     (NO silent in-memory fallback).
 */
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../src/config/db');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');
const { getSlotDefinitions } = require('../src/services/slotsEngine');
const { ensureSlotDocument } = require('../src/controllers/bookingController');

const PASS = '\x1b[32m[PASS]\x1b[0m';
const FAIL = '\x1b[31m[FAIL]\x1b[0m';

async function runRestartTest() {
  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   PERSISTENT MONGODB & RESTART VERIFICATION TEST');
  console.log('════════════════════════════════════════════════════════════\n');

  const persistentTestUri = 'mongodb://127.0.0.1:27017/yatra_restart_verify_disposable';
  delete process.env.MONGODB_MEMORY;
  process.env.NODE_ENV = 'production'; // Normal production mode — no silent fallback!

  // Step 1: Connect to persistent MongoDB
  console.log('[Step 1] Connecting to persistent test database on 127.0.0.1:27017...');
  await connectDB(persistentTestUri);

  // Clean the disposable test database
  await Promise.all([Slot.deleteMany({}), Family.deleteMany({})]);

  // Step 2: Book 3 people into a slot
  const testDate = '2026-12-20';
  const slotDef = getSlotDefinitions(testDate, false)[1]; // slot 2
  const slotDoc = await ensureSlotDocument(testDate, slotDef);

  const initialBookedCount = slotDoc.bookedCount;
  const initialOnlineRemaining = slotDef.onlineCapacity - initialBookedCount;

  console.log(`[Step 2] Initial state for ${testDate} ${slotDef.label}:`);
  console.log(`         Booked Count: ${initialBookedCount}, Seats Remaining: ${initialOnlineRemaining}`);

  // Reserve 3 seats
  const updatedSlot = await Slot.findOneAndUpdate(
    { slotKey: slotDoc.slotKey, bookedCount: { $lte: slotDef.onlineCapacity - 3 } },
    { $inc: { bookedCount: 3 } },
    { new: true }
  );

  const familyCode = 'RST001';
  const bookingId = 'bk_restart_test';
  await Family.create({
    familyCode,
    familyName: 'Gupta Parivar',
    leadPhone: '9812300000',
    accessPin: '9988',
    members: [{ name: 'G1' }, { name: 'G2' }, { name: 'G3' }],
    bookings: [{
      bookingId,
      visitDate: testDate,
      slotId: slotDef.slotId,
      channel: 'online',
      status: 'confirmed',
      checkStatus: null,
      bookedAt: new Date().toISOString()
    }],
    source: 'web'
  });

  const bookedCountBeforeRestart = updatedSlot.bookedCount;
  const seatsRemainingBeforeRestart = slotDef.onlineCapacity - bookedCountBeforeRestart;

  console.log(`         After booking 3 people:`);
  console.log(`         Family: ${familyCode} (3 members)`);
  console.log(`         Booked Count: ${bookedCountBeforeRestart}, Seats Remaining: ${seatsRemainingBeforeRestart}`);

  // Step 3: Simulate full server shutdown (disconnect DB, reset all in-memory mongoose state)
  console.log('\n[Step 3] Simulating server shutdown (disconnecting from DB)...');
  await disconnectDB();
  console.log('         ✓ Node process stopped, connection closed.');

  // Step 4: Simulate server restart (reconnect to persistent DB)
  console.log('\n[Step 4] Simulating server restart (reconnecting to persistent DB)...');
  await connectDB(persistentTestUri);
  console.log('         ✓ Node process restarted, reconnected to persistent storage.');

  // Step 5: Verify same slot balance and reopen booking
  const slotAfterRestart = await Slot.findOne({ slotKey: slotDoc.slotKey });
  const famAfterRestart = await Family.findOne({ familyCode: 'RST001', accessPin: '9988' });

  const bookedCountAfterRestart = slotAfterRestart.bookedCount;
  const seatsRemainingAfterRestart = slotDef.onlineCapacity - bookedCountAfterRestart;

  console.log(`\n[Step 5] Checking state after server restart:`);
  console.log(`         Booked Count: ${bookedCountAfterRestart} (expected: ${bookedCountBeforeRestart})`);
  console.log(`         Seats Remaining: ${seatsRemainingAfterRestart} (expected: ${seatsRemainingBeforeRestart})`);
  console.log(`         Family record found: ${famAfterRestart?.familyName} with booking ${famAfterRestart?.bookings[0]?.bookingId}`);

  const countsMatch = (bookedCountAfterRestart === bookedCountBeforeRestart) && (seatsRemainingAfterRestart === seatsRemainingBeforeRestart);
  const bookingSurvives = famAfterRestart && famAfterRestart.bookings[0].status === 'confirmed';

  if (countsMatch && bookingSurvives) {
    console.log(`\n${PASS} Restart Persistence: 3-person booking and exact slot balance survived server restart!`);
  } else {
    console.error(`\n${FAIL} Restart Persistence Failed! Counts or booking mismatch.`);
    process.exit(1);
  }

  // Step 6: Verify that normal production mode fails if DB is unavailable
  console.log('\n[Step 6] Testing unavailable MongoDB behavior (Production Mode)...');
  await disconnectDB();

  let errorThrown = false;
  try {
    // Attempt connection to non-existent MongoDB port
    await connectDB('mongodb://127.0.0.1:27999/non_existent_db');
  } catch (err) {
    errorThrown = true;
    console.log(`         Observed expected error: ${err.message}`);
  }

  if (errorThrown) {
    console.log(`${PASS} Production Mode Error Handling: Clear fatal error thrown on DB unavailability (NO silent fallback)`);
  } else {
    console.error(`${FAIL} Production Mode Error Handling Failed: App did not throw on unavailable DB!`);
    process.exit(1);
  }

  // Clean up disposable test database
  await connectDB(persistentTestUri);
  await mongoose.connection.db.dropDatabase();
  await disconnectDB();

  console.log('\n✓ All Persistence & Restart verification checks PASSED.\n');
}

runRestartTest().catch(err => {
  console.error('Fatal error in restart test:', err);
  process.exit(1);
});

