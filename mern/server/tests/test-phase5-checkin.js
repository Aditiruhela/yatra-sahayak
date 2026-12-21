/**
 * test-phase5-checkin.js — Verification test for Phase 5: Check-in, QR & Tracking.
 *
 * Requirements checked:
 * 1. Entry then exit:
 *    - Scan 1: null -> checked_in (HTTP 200, action: 'entry')
 *    - Scan 2: checked_in -> checked_out (HTTP 200, action: 'exit')
 *    - Scan 3: exit twice rejected (HTTP 400)
 * 2. Tampered QR rejected:
 *    - Modifying data or signature fails HMAC-SHA256 check (HTTP 400).
 * 3. Legacy payload accepted for staff only:
 *    - Non-staff caller gets HTTP 403 on legacy payload.
 *    - Staff caller gets HTTP 200 on legacy payload.
 * 4. Family tracking:
 *    - Requires pilgrim consent (HTTP 403 if unconsented).
 *    - Persists only the single last location per member.
 */

const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const { getKolkataTime } = require('../src/services/slotsEngine');
const Family = require('../src/models/Family');
const User = require('../src/models/User');

async function testPhase5() {
  console.log('[Phase 5 Test] Starting verification harness...');
  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8005, resolve));
  const baseUrl = 'http://127.0.0.1:8005/api';
  console.log('[Phase 5 Test] Server listening at ' + baseUrl);

  let failed = false;

  try {
    const { todayStr } = getKolkataTime();
    const testFamilyCode = 'CHK001';
    const testBookingId = 'bk_chk001';

    // Seed test family and confirmed booking for today
    await Family.findOneAndUpdate(
      { familyCode: testFamilyCode },
      {
        $set: {
          familyCode: testFamilyCode,
          familyName: 'Checkin Test Parivar',
          leadPhone: '9876500099',
          accessPin: '1234',
          members: [
            {
              name: 'Shraddhalu Devotee',
              hasPhone: true,
              trackingConsent: false,
              lastLocation: null,
              lastSeen: null
            }
          ],
          bookings: [
            {
              bookingId: testBookingId,
              visitDate: todayStr,
              slotId: 'n_slot1',
              channel: 'online',
              status: 'confirmed',
              checkStatus: null,
              bookedAt: new Date().toISOString()
            }
          ],
          source: 'web'
        }
      },
      { upsert: true, new: true }
    );

    // 1. Authenticate Staff (ephemeral test user)
    console.log('\n[Phase 5 Test] Authenticating staff...');
    const testStaffUsername = `test_chk_staff_${Date.now()}`;
    const testStaffPass = crypto.randomBytes(12).toString('hex');
    await User.create({
      username: testStaffUsername,
      passwordHash: await bcrypt.hash(testStaffPass, 10),
      name: 'Test Checkin Staff',
      role: 'staff',
      authProviders: ['local']
    });
    const staffLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testStaffUsername, password: testStaffPass })
    });
    const staffData = await staffLoginRes.json();
    const staffToken = staffData.token || staffData.accessToken;
    if (!staffToken) {
      console.error('❌ Failed to obtain staff token');
      failed = true;
    }

    // 2. Authenticate Pilgrim (for non-staff check)
    console.log('[Phase 5 Test] Authenticating pilgrim...');
    const pilgrimLoginRes = await fetch(`${baseUrl}/auth/interim-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: testFamilyCode, phone: '9876500099' })
    });
    const pilgrimData = await pilgrimLoginRes.json();
    const pilgrimToken = pilgrimData.token || pilgrimData.accessToken;

    // 3. Obtain HMAC-signed QR pass
    console.log('\n[Phase 5 Test 1] Obtaining HMAC-signed QR pass...');
    const qrRes = await fetch(`${baseUrl}/bookings/${testBookingId}/qr`, { headers: { Authorization: `Bearer ${pilgrimToken}` } });
    const qrData = await qrRes.json();
    if (qrRes.status === 200 && qrData.sig && qrData.qrPayload) {
      console.log('✅ Generated valid HMAC-SHA256 signed QR pass');
    } else {
      console.error('❌ Failed to generate signed QR:', qrData);
      failed = true;
    }

    // 4. TEST: Tampered QR Rejected (tamper with headcount or signature)
    console.log('\n[Phase 5 Test 2] Testing tampered QR rejection...');
    const tamperedPayload = JSON.parse(qrData.qrPayload);
    // Tamper with data while keeping original signature
    tamperedPayload.data.headcount = 99; // Tampered!
    tamperedPayload.data.familyCode = 'FORGED';

    const tamperedCheckRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: JSON.stringify(tamperedPayload) })
    });

    const tamperedData = await tamperedCheckRes.json();
    if (tamperedCheckRes.status === 400 && tamperedData.error && tamperedData.error.toLowerCase().includes('tamper')) {
      console.log('✅ Tampered QR successfully rejected with HTTP 400:', tamperedData.error);
    } else {
      console.error(`❌ Expected HTTP 400 for tampered QR, got ${tamperedCheckRes.status}:`, tamperedData);
      failed = true;
    }

    // 5. TEST: Legacy payload accepted for staff ONLY
    console.log('\n[Phase 5 Test 3] Testing Legacy QR payload authorization policy...');
    const legacyPayload = testFamilyCode; // raw code without HMAC

    // Non-staff (pilgrim) attempts legacy verification -> Expect HTTP 403
    const pilgrimLegacyRes = await fetch(`${baseUrl}/checkin/verify-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pilgrimToken}`
      },
      body: JSON.stringify({ qrPayload: legacyPayload })
    });
    const pilgrimLegacyData = await pilgrimLegacyRes.json();
    if (pilgrimLegacyRes.status === 403) {
      console.log('✅ Non-staff correctly blocked from using legacy payload (HTTP 403 Forbidden)');
    } else {
      console.error(`❌ Expected HTTP 403 for pilgrim legacy payload, got ${pilgrimLegacyRes.status}:`, pilgrimLegacyData);
      failed = true;
    }

    // Staff attempts legacy verification -> Expect HTTP 200
    const staffLegacyRes = await fetch(`${baseUrl}/checkin/verify-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: legacyPayload })
    });
    const staffLegacyData = await staffLegacyRes.json();
    if (staffLegacyRes.status === 200 && staffLegacyData.isLegacy === true) {
      console.log('✅ Staff successfully accepted with legacy QR payload (HTTP 200, isLegacy: true)');
    } else {
      console.error(`❌ Expected HTTP 200 for staff legacy payload, got ${staffLegacyRes.status}:`, staffLegacyData);
      failed = true;
    }

    // 6. TEST: Entry then Exit (State Machine Toggle)
    console.log('\n[Phase 5 Test 4] Testing Entry then Exit state transitions...');
    const validQrString = qrData.qrPayload;

    // Transition 1: null -> checked_in (Entry)
    const scan1Res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: validQrString })
    });
    const scan1Data = await scan1Res.json();
    if (scan1Res.status === 200 && scan1Data.checkStatus === 'checked_in' && scan1Data.action === 'entry') {
      console.log('✅ Scan 1 (Entry) succeeded: checkStatus is "checked_in"');
    } else {
      console.error('❌ Scan 1 (Entry) failed:', scan1Data);
      failed = true;
    }

    // Transition 2: checked_in -> checked_out (Exit)
    const scan2Res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: validQrString })
    });
    const scan2Data = await scan2Res.json();
    if (scan2Res.status === 200 && scan2Data.checkStatus === 'checked_out' && scan2Data.action === 'exit') {
      console.log('✅ Scan 2 (Exit) succeeded: checkStatus is "checked_out"');
    } else {
      console.error('❌ Scan 2 (Exit) failed:', scan2Data);
      failed = true;
    }

    // Transition 3: Exit twice rejected
    const scan3Res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: validQrString })
    });
    const scan3Data = await scan3Res.json();
    if (scan3Res.status === 400 && scan3Data.error && scan3Data.error.toLowerCase().includes('exit twice rejected')) {
      console.log('✅ Scan 3 correctly rejected: Exit twice blocked (HTTP 400):', scan3Data.error);
    } else {
      console.error(`❌ Expected HTTP 400 on exit twice, got ${scan3Res.status}:`, scan3Data);
      failed = true;
    }

    // 7. TEST: Family Location Tracking (Consent & Last Location Only)
    console.log('\n[Phase 5 Test 5] Testing Family Tracking with consent & last-location only...');
    
    // Attempt tracking without consent -> Expect HTTP 403
    const noConsentRes = await fetch(`${baseUrl}/tracking/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyCode: testFamilyCode,
        memberIndex: 0,
        latitude: 27.4924,
        longitude: 77.6737,
        consent: false
      })
    });
    if (noConsentRes.status === 403) {
      console.log('✅ Tracking without consent rejected with HTTP 403 Forbidden');
    } else {
      console.error(`❌ Expected HTTP 403 for unconsented tracking, got ${noConsentRes.status}`);
      failed = true;
    }

    // Grant consent and record location update 1
    await fetch(`${baseUrl}/tracking/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyCode: testFamilyCode,
        memberIndex: 0,
        consent: true
      })
    });

    await fetch(`${baseUrl}/tracking/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyCode: testFamilyCode,
        memberIndex: 0,
        latitude: 27.4920,
        longitude: 77.6730,
        zone: 'Entry Gate 1',
        consent: true
      })
    });

    // Record location update 2 (should overwrite location 1, storing ONLY the last location)
    await fetch(`${baseUrl}/tracking/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        familyCode: testFamilyCode,
        memberIndex: 0,
        latitude: 27.4950,
        longitude: 77.6760,
        zone: 'Garbhagriha Corridor',
        consent: true
      })
    });

    // Staff inspects family tracking
    const trackingRes = await fetch(`${baseUrl}/tracking/family/${testFamilyCode}`, {
      headers: { Authorization: `Bearer ${staffToken}` }
    });
    const trackingData = await trackingRes.json();
    const memberTracking = trackingData.members[0];

    if (
      memberTracking &&
      memberTracking.lastLocation &&
      memberTracking.lastLocation.latitude === 27.4950 &&
      memberTracking.lastLocation.zone === 'Garbhagriha Corridor'
    ) {
      console.log('✅ Family tracking verified: holds ONLY last location (Garbhagriha Corridor, Lat: 27.4950)');
    } else {
      console.error('❌ Tracking data mismatch:', memberTracking);
      failed = true;
    }

  } catch (err) {
    console.error('❌ Phase 5 Test encountered unexpected error:', err);
    failed = true;
  } finally {
    await User.deleteMany({ username: /^test_chk_staff_/ }).catch(() => {});
    server.close();
    await disconnectDB();
  }

  if (failed) {
    console.error('\n❌ Phase 5 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 5 CHECK PASSED: Entry then exit verified, tampered QR rejected, legacy payload accepted for staff only.');
    process.exit(0);
  }
}

testPhase5();
