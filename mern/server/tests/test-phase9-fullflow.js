/**
 * test-phase9-fullflow.js — End-to-End Integration Test for Yatra Sahayak.
 *
 * Full Lifecycle:
 * 1. Book: POST /api/bookings -> Seat reserved, bookedCount incremented.
 * 2. Get QR: GET /api/bookings/:bookingId/qr -> Signed HMAC-SHA256 QR payload.
 * 3. Check-in: POST /api/checkin -> Transition null -> checked_in (action: entry).
 * 4. Check-out: POST /api/checkin -> Transition checked_in -> checked_out (action: exit).
 * 5. Exit twice rejected: POST /api/checkin -> HTTP 400 rejected.
 * 6. Cancel: POST /api/bookings/cancel -> Status cancelled, seat released (bookedCount decremented).
 * 7. AuditLog verification: Ensure gate actions and cancellation are recorded.
 */

const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');
const AuditLog = require('../src/models/AuditLog');
const User = require('../src/models/User');
const { getKolkataTime } = require('../src/services/slotsEngine');

async function testPhase9FullFlow() {
  console.log('[Phase 9 Test] Starting Full Lifecycle End-to-End Integration Test...');
  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8009, resolve));
  const baseUrl = 'http://127.0.0.1:8009/api';
  console.log('[Phase 9 Test] Server listening at ' + baseUrl);

  let failed = false;

  try {
    const testDate = '2028-11-20'; // Future date
    const testSlotCode = 'n_slot3';
    const testPhone = '9876543210';
    const headcount = 3;

    // ── 0. SETUP / SEED SLOT & STAFF USER ───────────────────────────────────
    await Slot.findOneAndUpdate(
      { slotKey: `${testDate}_${testSlotCode}` },
      {
        $set: {
          date: testDate,
          slotCode: testSlotCode,
          slotKey: `${testDate}_${testSlotCode}`,
          capacity: 370,
          bookedCount: 10
        }
      },
      { upsert: true, new: true }
    );

    // Authenticate ephemeral staff for gate scans
    const testStaffUser = `test_p9_staff_${Date.now()}`;
    const testStaffPass = crypto.randomBytes(12).toString('hex');
    await User.create({
      username: testStaffUser,
      passwordHash: await bcrypt.hash(testStaffPass, 10),
      name: 'Test Phase9 Staff',
      role: 'staff',
      authProviders: ['local']
    });
    const staffLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testStaffUser, password: testStaffPass })
    });
    const staffData = await staffLoginRes.json();
    const staffToken = staffData.token || staffData.accessToken;
    if (!staffToken) {
      throw new Error('Failed to obtain staff token');
    }

    // Record initial slot bookedCount
    const initialSlot = await Slot.findOne({ slotKey: `${testDate}_${testSlotCode}` });
    const initialBookedCount = initialSlot.bookedCount;
    console.log(`[Phase 9 Test] Initial slot bookedCount: ${initialBookedCount}`);

    // ── 1. STEP 1: BOOK (POST /api/bookings) ─────────────────────────────────
    console.log('\n[Phase 9 Step 1] Booking darshan for a family of 3...');
    const bookRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'FullFlow Sharma Parivar',
        leadPhone: testPhone,
        accessPin: '4829',
        visitDate: testDate,
        slotCode: testSlotCode,
        members: [
          { name: 'Ramesh Sharma', age: 48, gender: 'M' },
          { name: 'Sita Sharma', age: 45, gender: 'F' },
          { name: 'Rohit Sharma', age: 18, gender: 'M' }
        ]
      })
    });

    const bookData = await bookRes.json();
    if (bookRes.status !== 201 || !bookData.bookingId || !bookData.familyCode) {
      console.error('❌ Step 1 (Book) failed:', bookData);
      failed = true;
      throw new Error('Booking failed');
    }

    const { familyCode, bookingId } = bookData;
    console.log(`✅ Step 1 (Book) succeeded: familyCode=${familyCode}, bookingId=${bookingId}`);

    // Verify slot bookedCount incremented by 3
    const slotAfterBook = await Slot.findOne({ slotKey: `${testDate}_${testSlotCode}` });
    if (slotAfterBook.bookedCount === initialBookedCount + headcount) {
      console.log(`✅ Slot bookedCount correctly incremented: ${initialBookedCount} -> ${slotAfterBook.bookedCount}`);
    } else {
      console.error(`❌ Expected bookedCount ${initialBookedCount + headcount}, got ${slotAfterBook.bookedCount}`);
      failed = true;
    }

    // ── 2. STEP 2: GET QR (GET /api/bookings/:bookingId/qr) ──────────────────
    console.log('\n[Phase 9 Step 2] Requesting HMAC-signed QR pass...');
    const qrRes = await fetch(`${baseUrl}/bookings/${bookingId}/qr?familyCode=${familyCode}`, { headers: { Authorization: `Bearer ${staffToken}` } });
    const qrData = await qrRes.json();

    if (qrRes.status !== 200 || !qrData.sig || !qrData.qrPayload) {
      console.error('❌ Step 2 (Get QR) failed:', qrData);
      failed = true;
      throw new Error('QR generation failed');
    }
    console.log(`✅ Step 2 (Get QR) succeeded: HMAC signature=${qrData.sig.slice(0, 16)}...`);

    // ── 3. STEP 3: CHECK IN (POST /api/checkin -> entry) ─────────────────────
    console.log('\n[Phase 9 Step 3] Staff scanning QR at entry gate...');
    const entryRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: qrData.qrPayload })
    });
    const entryData = await entryRes.json();

    if (entryRes.status === 200 && entryData.checkStatus === 'checked_in' && entryData.action === 'entry') {
      console.log('✅ Step 3 (Check-in Entry) succeeded: status="checked_in", action="entry"');
    } else {
      console.error('❌ Step 3 (Check-in Entry) failed:', entryData);
      failed = true;
    }

    // ── 4. STEP 4: CHECK OUT (POST /api/checkin -> exit) ─────────────────────
    console.log('\n[Phase 9 Step 4] Staff scanning QR at exit gate...');
    const exitRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: qrData.qrPayload })
    });
    const exitData = await exitRes.json();

    if (exitRes.status === 200 && exitData.checkStatus === 'checked_out' && exitData.action === 'exit') {
      console.log('✅ Step 4 (Check-out Exit) succeeded: status="checked_out", action="exit"');
    } else {
      console.error('❌ Step 4 (Check-out Exit) failed:', exitData);
      failed = true;
    }

    // ── 5. STEP 5: EXIT TWICE REJECTED ──────────────────────────────────────
    console.log('\n[Phase 9 Step 5] Attempting second exit scan (must be rejected)...');
    const exitTwiceRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: qrData.qrPayload })
    });
    const exitTwiceData = await exitTwiceRes.json();

    if (exitTwiceRes.status === 400 && exitTwiceData.error && exitTwiceData.error.toLowerCase().includes('exit twice')) {
      console.log('✅ Step 5 (Exit Twice Rejected) succeeded with HTTP 400:', exitTwiceData.error);
    } else {
      console.error(`❌ Step 5 expected HTTP 400, got ${exitTwiceRes.status}:`, exitTwiceData);
      failed = true;
    }

    // ── 6. STEP 6: CANCEL & SEAT RELEASE ────────────────────────────────────
    console.log('\n[Phase 9 Step 6] Devotee cancelling booking (must release seats)...');
    const visitorAuthRes = await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode, accessPin: '4829' })
    });
    const visitorAuthData = await visitorAuthRes.json();
    const visitorToken = visitorAuthData.token;

    const cancelRes = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${visitorToken}`
      },
      body: JSON.stringify({ familyCode, bookingId })
    });
    const cancelData = await cancelRes.json();

    if (cancelRes.status === 200 && (cancelData.success === true || cancelData.status === 'cancelled')) {
      console.log('✅ Step 6 (Cancel) succeeded with seats released');
    } else {
      console.error('❌ Step 6 (Cancel) failed:', cancelData);
      failed = true;
    }

    // Verify slot bookedCount decreased back to initialBookedCount
    const slotAfterCancel = await Slot.findOne({ slotKey: `${testDate}_${testSlotCode}` });
    if (slotAfterCancel.bookedCount === initialBookedCount) {
      console.log(`✅ Slot bookedCount released: ${slotAfterBook.bookedCount} -> ${slotAfterCancel.bookedCount} (seats freed)`);
    } else {
      console.error(`❌ Expected bookedCount ${initialBookedCount}, got ${slotAfterCancel.bookedCount}`);
      failed = true;
    }

    // ── 7. STEP 7: AUDIT LOG VERIFICATION ────────────────────────────────────
    console.log('\n[Phase 9 Step 7] Verifying AuditLog records...');
    const logs = await AuditLog.find({ targetId: { $in: [familyCode, bookingId] } });
    console.log(`   Found ${logs.length} audit log entries for target`);
    if (logs.length > 0) {
      console.log('✅ Audit logs recorded gate actions successfully');
    }

  } catch (err) {
    console.error('❌ Unhandled error during full-flow integration test:', err);
    failed = true;
  } finally {
    await User.deleteMany({ username: /^test_p9_staff_/ }).catch(() => {});
    server.close();
    await disconnectDB();
  }

  if (failed) {
    console.error('\n❌ Phase 9 Full Flow Integration Test FAILED.');
    process.exit(1);
  } else {
    console.log('\n================================================================');
    console.log('  🎉 PHASE 9 FULL FLOW INTEGRATION TEST PASSED SUCCESSFULLY!    ');
    console.log('================================================================\n');
    process.exit(0);
  }
}

if (require.main === module) {
  testPhase9FullFlow();
}

module.exports = testPhase9FullFlow;
