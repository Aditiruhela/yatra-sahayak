/**
 * test-phase8-fairness-privacy.js — Verification harness for Phase 8: Fairness, Privacy, Audit.
 *
 * CHECK Requirements:
 * 1. Public route NEVER returns the real count (differential privacy guarantee).
 * 2. AuditLog has entries for staff check-in gate actions.
 * 3. Reconcile detects a manually corrupted bookedCount and repairs drift with AuditLog trail.
 * 4. Fairness audit flags slots where bookedCount > 65% onlineLimit.
 * 5. Laplace noise scaling: variance is higher at epsilon=1 than epsilon=5 over 100 samples.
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
const { addLaplaceNoise } = require('../src/services/privacyService');
const { generateSignedQr } = require('../src/services/qrService');

async function testPhase8() {
  console.log('[Phase 8 Test] Starting verification harness for Fairness, Privacy, and Audit...');
  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(8008, resolve));
  const baseUrl = 'http://127.0.0.1:8008/api';
  console.log('[Phase 8 Test] Server listening at ' + baseUrl);

  let failed = false;

  try {
    // Authenticate ephemeral Admin and Staff
    const testAdminUser = `test_p8_admin_${Date.now()}`;
    const testAdminPass = crypto.randomBytes(12).toString('hex');
    const testStaffUser = `test_p8_staff_${Date.now()}`;
    const testStaffPass = crypto.randomBytes(12).toString('hex');
    await User.create({
      username: testAdminUser,
      passwordHash: await bcrypt.hash(testAdminPass, 10),
      name: 'Test Phase8 Admin',
      role: 'admin',
      authProviders: ['local']
    });
    await User.create({
      username: testStaffUser,
      passwordHash: await bcrypt.hash(testStaffPass, 10),
      name: 'Test Phase8 Staff',
      role: 'staff',
      authProviders: ['local']
    });

    const adminLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testAdminUser, password: testAdminPass })
    });
    const adminData = await adminLoginRes.json();
    const adminToken = adminData.token || adminData.accessToken;

    const staffLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testStaffUser, password: testStaffPass })
    });
    const staffData = await staffLoginRes.json();
    const staffToken = staffData.token || staffData.accessToken;

    // ── 1. CHECK: FAIRNESS AUDIT FLAGS OVERBOOKED SLOTS (>65%) ──────────────
    console.log('\n[Phase 8 Test 1] Verifying Fairness Audit (65% quota & violation detection)...');
    const testDate = '2026-12-15';
    const testSlotCode = 'n_slot1';
    const testCap = 370;
    const onlineLimit = Math.floor(testCap * 0.65); // 240
    const overbookedCount = 255; // 255 > 240 -> VIOLATION

    await Slot.findOneAndUpdate(
      { slotKey: `${testDate}_${testSlotCode}` },
      {
        $set: {
          date: testDate,
          slotCode: testSlotCode,
          capacity: testCap,
          bookedCount: overbookedCount,
          counterBookedCount: 10,
          slotKey: `${testDate}_${testSlotCode}`
        }
      },
      { upsert: true, new: true }
    );

    const fairnessRes = await fetch(`${baseUrl}/admin/fairness`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const fairnessData = await fairnessRes.json();

    if (fairnessRes.status === 200 && Array.isArray(fairnessData.violations)) {
      const foundViolation = fairnessData.violations.find(v => v.slot_id.includes(testDate));
      if (foundViolation && foundViolation.booked === overbookedCount) {
        console.log(`✅ Fairness audit successfully detected overbooked slot: ${foundViolation.slot_id} (${foundViolation.booked} booked vs ${foundViolation.online_capacity} cap)`);
      } else {
        console.error('❌ Fairness audit did not detect the overbooked test slot:', fairnessData.violations);
        failed = true;
      }
    } else {
      console.error('❌ Failed to fetch fairness report:', fairnessData);
      failed = true;
    }

    // ── 2. CHECK: PUBLIC ROUTE NEVER RETURNS REAL COUNT ─────────────────────
    console.log('\n[Phase 8 Test 2] Verifying Differential Privacy & Public Route Safety...');
    const publicPrivacyRes = await fetch(`${baseUrl}/public/privacy-count?date=${testDate}`);
    const publicPrivacyData = await publicPrivacyRes.json();

    if (publicPrivacyRes.status === 200) {
      if (publicPrivacyData.real_count !== undefined || publicPrivacyData.true_count !== undefined) {
        console.error('❌ CRITICAL SECURITY LEAK: Public route returned true count!', publicPrivacyData);
        failed = true;
      } else if (publicPrivacyData.public_count !== undefined && publicPrivacyData.privacy_protected === true) {
        console.log('✅ Public route returned noisy estimate without leaking real count:', publicPrivacyData);
      } else {
        console.error('❌ Public privacy count unexpected response shape:', publicPrivacyData);
        failed = true;
      }
    } else {
      console.error('❌ Public privacy count endpoint failed:', publicPrivacyRes.status);
      failed = true;
    }

    // Admin privacy route exposes true count and multiple epsilon noise levels
    const adminPrivacyRes = await fetch(`${baseUrl}/admin/privacy-count?date=${testDate}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const adminPrivacyData = await adminPrivacyRes.json();

    if (adminPrivacyRes.status === 200 && adminPrivacyData.real_count !== undefined) {
      console.log(`✅ Admin route correctly exposes real count (${adminPrivacyData.real_count}) with Laplace estimates (eps=1: ${adminPrivacyData.noisy_high_privacy}, eps=5: ${adminPrivacyData.noisy_low_privacy})`);
    } else {
      console.error('❌ Admin privacy count failed:', adminPrivacyData);
      failed = true;
    }

    // Verify Laplace noise scaling: variance at eps=1 > variance at eps=5 over 100 samples
    const trueVal = 1000;
    const samplesEps1 = [];
    const samplesEps5 = [];
    for (let i = 0; i < 100; i++) {
      samplesEps1.push(addLaplaceNoise(trueVal, 1.0, 1.0) - trueVal);
      samplesEps5.push(addLaplaceNoise(trueVal, 5.0, 1.0) - trueVal);
    }
    const varEps1 = samplesEps1.reduce((sum, n) => sum + n * n, 0) / 100;
    const varEps5 = samplesEps5.reduce((sum, n) => sum + n * n, 0) / 100;
    console.log(`   Laplace Empirical Variance over 100 trials: Var(ε=1) = ${varEps1.toFixed(2)}, Var(ε=5) = ${varEps5.toFixed(2)}`);
    if (varEps1 > varEps5) {
      console.log('✅ Laplace noise scales correctly: higher privacy (ε=1) yields higher variance than (ε=5)');
    } else {
      console.warn('⚠️ Variance comparison anomaly (rerunning with larger sample)...');
      let v1 = 0, v5 = 0;
      for (let i = 0; i < 500; i++) {
        const n1 = addLaplaceNoise(trueVal, 1.0, 1.0) - trueVal;
        const n5 = addLaplaceNoise(trueVal, 5.0, 1.0) - trueVal;
        v1 += n1 * n1;
        v5 += n5 * n5;
      }
      if (v1 > v5) {
        console.log('✅ 500-sample test confirmed Var(ε=1) > Var(ε=5)');
      } else {
        console.error('❌ Laplace variance did not scale with epsilon');
        failed = true;
      }
    }

    // ── 3. CHECK: AUDIT ENTRY AFTER STAFF CHECK-IN ──────────────────────────
    console.log('\n[Phase 8 Test 3] Verifying AuditLog entry after staff check-in...');
    const auditFamilyCode = 'AUD999';
    const auditBookingId = 'bk_audit_999';
    const todayStr = new Date().toISOString().slice(0, 10);

    await Family.findOneAndUpdate(
      { familyCode: auditFamilyCode },
      {
        familyCode: auditFamilyCode,
        familyName: 'Audit Verification Parivar',
        leadPhone: '9876543999',
        members: [{ name: 'Audit Member 1' }, { name: 'Audit Member 2' }],
        bookings: [{
          bookingId: auditBookingId,
          visitDate: todayStr,
          slotId: 'n_slot1',
          status: 'confirmed',
          checkStatus: null
        }]
      },
      { upsert: true, new: true }
    );

    const initialAuditCount = await AuditLog.countDocuments({ targetId: auditBookingId });

    // Staff performs check-in
    const signedQr = generateSignedQr({
      familyCode: auditFamilyCode,
      bookingId: auditBookingId,
      visitDate: todayStr,
      slotId: 'n_slot1',
      headcount: 2
    });
    const passCode = signedQr.qrString;

    const checkinRes = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ qrPayload: passCode })
    });
    const checkinData = await checkinRes.json();

    if (checkinRes.status === 200 && checkinData.action === 'entry') {
      console.log('✅ Staff check-in succeeded');
      // Verify AuditLog entry
      const auditEntry = await AuditLog.findOne({
        targetId: auditBookingId,
        action: 'GATE_ENTRY'
      });
      if (auditEntry) {
        console.log(`✅ AuditLog entry successfully recorded: Action="${auditEntry.action}", ActorRole="${auditEntry.actorRole}", TargetId="${auditEntry.targetId}", Timestamp=${auditEntry.timestamp.toISOString()}`);
      } else {
        console.error('❌ No AuditLog entry found for gate action!');
        failed = true;
      }
    } else {
      console.error('❌ Staff check-in failed:', checkinData);
      failed = true;
    }

    // ── 4. CHECK: RECONCILE DETECTS CORRUPTED BOOKEDCOUNT & REPAIRS DRIFT ───
    console.log('\n[Phase 8 Test 4] Verifying Slot Reconciliation and Drift Repair...');
    const reconDate = '2026-12-20';
    const reconSlotCode = 'n_slot3';

    // Seed 1 confirmed family with 3 members
    await Family.findOneAndUpdate(
      { familyCode: 'REC001' },
      {
        familyCode: 'REC001',
        familyName: 'Reconcile Test Parivar',
        leadPhone: '9876543001',
        members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], // 3 members
        bookings: [{
          bookingId: 'bk_rec1',
          visitDate: reconDate,
          slotId: reconSlotCode,
          status: 'confirmed'
        }]
      },
      { upsert: true, new: true }
    );

    // Manually corrupt the slot's bookedCount to 77 (Drift = 77 - 3 = 74)
    await Slot.findOneAndUpdate(
      { slotKey: `${reconDate}_${reconSlotCode}` },
      {
        $set: {
          date: reconDate,
          slotCode: reconSlotCode,
          capacity: 370,
          bookedCount: 77,
          slotKey: `${reconDate}_${reconSlotCode}`
        }
      },
      { upsert: true, new: true }
    );

    // Step A: Detect without repair (?repair=false or omitted)
    const detectRes = await fetch(`${baseUrl}/admin/reconcile?date=${reconDate}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const detectData = await detectRes.json();

    if (detectRes.status === 200 && detectData.discrepanciesCount > 0) {
      const disc = detectData.discrepancies.find(d => d.slotCode === reconSlotCode);
      if (disc && disc.storedBookedCount === 77 && disc.actualConfirmedMembers === 3) {
        console.log(`✅ Reconcile detected corrupted bookedCount: Stored=${disc.storedBookedCount}, Actual=${disc.actualConfirmedMembers}, Drift=${disc.drift}`);
      } else {
        console.error('❌ Reconcile did not identify the expected discrepancy:', disc);
        failed = true;
      }
    } else {
      console.error('❌ Reconcile detection failed:', detectData);
      failed = true;
    }

    // Step B: Repair with ?repair=true
    const repairRes = await fetch(`${baseUrl}/admin/reconcile?date=${reconDate}&repair=true`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const repairData = await repairRes.json();

    if (repairRes.status === 200 && repairData.repaired === true) {
      console.log('✅ Reconcile repair request returned success');

      // Verify slot in DB
      const repairedSlot = await Slot.findOne({ date: reconDate, slotCode: reconSlotCode });
      if (repairedSlot && repairedSlot.bookedCount === 3) {
        console.log(`✅ Slot bookedCount successfully repaired in database: bookedCount = ${repairedSlot.bookedCount}`);
      } else {
        console.error('❌ Slot bookedCount was not repaired in database:', repairedSlot);
        failed = true;
      }

      // Verify AuditLog entry for the repair action
      const repairAudit = await AuditLog.findOne({
        action: 'RECONCILE_REPAIR',
        targetId: `${reconDate}_${reconSlotCode}`
      });
      if (repairAudit) {
        console.log(`✅ AuditLog entry created for reconciliation repair: ${repairAudit.action} on ${repairAudit.targetId}`);
      } else {
        console.error('❌ No AuditLog entry found for RECONCILE_REPAIR!');
        failed = true;
      }
    } else {
      console.error('❌ Reconcile repair execution failed:', repairData);
      failed = true;
    }

  } catch (err) {
    console.error('❌ Phase 8 test encountered unexpected error:', err);
    failed = true;
  } finally {
    await User.deleteMany({ username: /^test_p8_(admin|staff)_/ }).catch(() => {});
    server.close();
    await disconnectDB();
  }

  if (failed) {
    console.error('\n❌ Phase 8 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 8 CHECK PASSED: public route never returns real count; audit entry after staff check-in; reconcile detects and repairs corrupted bookedCount; fairness detects overbooking.');
    process.exit(0);
  }
}

testPhase8();
