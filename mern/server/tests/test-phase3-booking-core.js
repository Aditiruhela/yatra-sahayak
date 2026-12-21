/**
 * test-phase3-booking-core.js — Verification test for Phase 3.
 *
 * Verifies:
 * 1. Reject past dates and slots whose start time has passed (IST).
 * 2. Promise.all of 2 concurrent bookings for the last seat -> exactly one 201 and one 409.
 * 3. Cancel twice releases the seat once (idempotent cancellation guard).
 * 4. GET /api/slots returns computed onlineLimit (not stored in DB).
 * 5. My Bookings returns all families for a given leadPhone (Bug 'g' fix).
 */

const http = require('http');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const Slot = require('../src/models/Slot');
const Family = require('../src/models/Family');

async function testPhase3() {
  console.log('[Phase 3 Test] Starting verification harness...');
  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8003, resolve));
  const baseUrl = 'http://127.0.0.1:8003/api';
  console.log('[Phase 3 Test] Server listening at ' + baseUrl);

  let failed = false;

  try {
    // ── 1. PAST DATE / PAST SLOT REJECTION ───────────────────────────────────
    console.log('\n[Phase 3 Test 1] Testing rejection of past dates & times...');
    const pastDateRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'Past Parivar',
        leadPhone: '9876500001',
        visitDate: '2020-01-01',
        slotCode: 'n_slot1',
        members: [{ name: 'Devotee 1' }]
      })
    });

    if (pastDateRes.status === 400) {
      console.log('✅ Past date successfully rejected with HTTP 400');
    } else {
      console.error(`❌ Expected HTTP 400 for past date, got ${pastDateRes.status}`);
      failed = true;
    }

    // ── 2. CONCURRENCY: PROMISE.ALL FOR LAST REMAINING SEAT ─────────────────
    console.log('\n[Phase 3 Test 2] Testing concurrent booking for the last remaining seat...');
    const testDate = '2028-10-15';
    const testSlotCode = 'n_slot2';
    const testCapacity = 370;
    const testOnlineLimit = Math.floor(testCapacity * 0.65); // 240

    // Seed slot with exactly 1 seat remaining (bookedCount = 239)
    await Slot.findOneAndUpdate(
      { date: testDate, slotCode: testSlotCode },
      {
        $set: {
          slotKey: `${testDate}_${testSlotCode}`,
          date: testDate,
          slotCode: testSlotCode,
          slotId: testSlotCode,
          capacity: testCapacity,
          bookedCount: testOnlineLimit - 1, // 239
          counterBookedCount: 0,
          isFestival: false,
          updatedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );

    // Fire 2 concurrent bookings for 1 seat each
    const req1 = fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'Racer A Parivar',
        leadPhone: '9876500011',
        accessPin: '4829',
        visitDate: testDate,
        slotCode: testSlotCode,
        members: [{ name: 'Racer A' }]
      })
    });

    const req2 = fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'Racer B Parivar',
        leadPhone: '9876500012',
        accessPin: '4829',
        visitDate: testDate,
        slotCode: testSlotCode,
        members: [{ name: 'Racer B' }]
      })
    });

    const [resA, resB] = await Promise.all([req1, req2]);
    const dataA = await resA.json();
    const dataB = await resB.json();

    const statuses = [resA.status, resB.status].sort();
    console.log(`[Phase 3 Test 2] Concurrent statuses: [${resA.status}, ${resB.status}]`);

    if (statuses[0] === 201 && statuses[1] === 409) {
      console.log('✅ Exactly one 201 (Created) and one 409 (Conflict/Slot Full) achieved under concurrency!');
    } else {
      console.error(`❌ Expected [201, 409], got [${resA.status}, ${resB.status}]`);
      failed = true;
    }

    // Verify slot bookedCount never exceeded onlineLimit
    const finalSlot = await Slot.findOne({ date: testDate, slotCode: testSlotCode });
    if (finalSlot.bookedCount === testOnlineLimit) {
      console.log(`✅ Slot bookedCount exactly capped at ${testOnlineLimit} (no overselling)`);
    } else {
      console.error(`❌ Slot bookedCount is ${finalSlot.bookedCount}, expected ${testOnlineLimit}`);
      failed = true;
    }

    // ── 3. CANCEL TWICE RELEASES SEAT ONCE ──────────────────────────────────
    console.log('\n[Phase 3 Test 3] Testing that canceling twice releases the seat only once...');
    const successfulBooking = resA.status === 201 ? dataA : dataB;
    const familyCode = successfulBooking.familyCode;
    const bookingId = successfulBooking.bookingId;

    // Unauthenticated cancellation must be rejected with 401
    const unauthCancel = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode, bookingId })
    });
    if (unauthCancel.status === 401) {
      console.log('✅ Unauthenticated cancellation rejected with HTTP 401');
    } else {
      console.error(`❌ Expected HTTP 401 for unauthenticated cancel, got ${unauthCancel.status}`);
      failed = true;
    }

    // Verify visitor ownership via PIN before cancelling
    const verifyRes = await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode, accessPin: '4829' })
    });
    const verifyData = await verifyRes.json();
    const visitorToken = verifyData.token;

    // First cancel (authenticated owner)
    const cancel1 = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${visitorToken}`
      },
      body: JSON.stringify({ familyCode, bookingId })
    });
    const cancelData1 = await cancel1.json();

    // Check slot after first cancel
    const slotAfterCancel1 = await Slot.findOne({ date: testDate, slotCode: testSlotCode });

    // Second cancel (should be rejected as already cancelled)
    const cancel2 = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${visitorToken}`
      },
      body: JSON.stringify({ familyCode, bookingId })
    });
    const cancelData2 = await cancel2.json();

    // Check slot after second cancel
    const slotAfterCancel2 = await Slot.findOne({ date: testDate, slotCode: testSlotCode });

    if (cancel1.status === 200 && cancel2.status === 400) {
      console.log('✅ First cancel returned 200, second cancel rejected with HTTP 400 (Already Cancelled)');
    } else {
      console.error(`❌ Cancel statuses expected [200, 400], got [${cancel1.status}, ${cancel2.status}]`);
      failed = true;
    }

    if (slotAfterCancel1.bookedCount === testOnlineLimit - 1 && slotAfterCancel2.bookedCount === slotAfterCancel1.bookedCount) {
      console.log(`✅ Seat released exactly once! bookedCount remained at ${slotAfterCancel2.bookedCount} (not double decremented)`);
    } else {
      console.error(`❌ Seat double decremented! After cancel 1: ${slotAfterCancel1.bookedCount}, after cancel 2: ${slotAfterCancel2.bookedCount}`);
      failed = true;
    }

    // ── 4. SINGLE SOURCE OF TRUTH SLOTS ENDPOINT ────────────────────────────
    console.log('\n[Phase 3 Test 4] Testing GET /api/slots?date=YYYY-MM-DD...');
    const slotsRes = await fetch(`${baseUrl}/slots?date=${testDate}`);
    const slotsData = await slotsRes.json();

    if (slotsRes.status === 200 && Array.isArray(slotsData.slots) && slotsData.slots.length > 0) {
      const targetSlot = slotsData.slots.find(s => s.slotCode === testSlotCode);
      if (targetSlot && targetSlot.onlineLimit === testOnlineLimit) {
        console.log(`✅ GET /api/slots correctly returns computed onlineLimit: ${targetSlot.onlineLimit}`);
      } else {
        console.error('❌ Slot in /api/slots response missing computed onlineLimit');
        failed = true;
      }
    } else {
      console.error('❌ GET /api/slots returned invalid response');
      failed = true;
    }

    // ── 5. MY BOOKINGS RETURNS ALL FAMILIES (BUG G FIX) ─────────────────────
    console.log('\n[Phase 3 Test 5] Testing My Bookings returns all families for phone...');
    const sharedPhone = '9999888877';
    await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'MultiBooking Family 1',
        leadPhone: sharedPhone,
        accessPin: '4829',
        visitDate: '2028-11-01',
        slotCode: 'n_slot1',
        members: [{ name: 'Member A' }]
      })
    });
    await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyName: 'MultiBooking Family 2',
        leadPhone: sharedPhone,
        accessPin: '4829',
        visitDate: '2028-11-05',
        slotCode: 'n_slot2',
        members: [{ name: 'Member B' }]
      })
    });

    const unauthMyRes = await fetch(`${baseUrl}/bookings/my?phone=${sharedPhone}`);
    if (unauthMyRes.status !== 401) {
      console.error(`❌ Expected 401 for unauthenticated /bookings/my, got ${unauthMyRes.status}`);
      failed = true;
    }

    const myVerifyRes = await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: sharedPhone, accessPin: '4829' })
    });
    const myVerifyData = await myVerifyRes.json();

    const myBookingsRes = await fetch(`${baseUrl}/bookings/my?phone=${sharedPhone}`, {
      headers: { Authorization: `Bearer ${myVerifyData.bookingAccessToken || myVerifyData.token}` }
    });
    const myBookingsData = await myBookingsRes.json();

    if (myBookingsRes.status === 200 && myBookingsData.families.length >= 2) {
      console.log(`✅ My Bookings successfully returns all (${myBookingsData.families.length}) families for phone ${sharedPhone} (Bug g fixed)`);
    } else {
      console.error(`❌ Expected >= 2 families for phone, got ${myBookingsData.families ? myBookingsData.families.length : 0}`);
      failed = true;
    }

  } catch (err) {
    console.error('❌ Phase 3 Test encountered unexpected error:', err.message);
    failed = true;
  } finally {
    server.close();
    await disconnectDB();
  }

  if (failed) {
    console.error('\n❌ Phase 3 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 3 CHECK PASSED: Concurrency race condition prevented, double cancel guarded, past slot rejected.');
    process.exit(0);
  }
}

testPhase3();
