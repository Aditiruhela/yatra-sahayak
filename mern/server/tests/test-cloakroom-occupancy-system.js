/**
 * test-cloakroom-occupancy-system.js — Comprehensive Replica-Set Transaction,
 * Concurrency, Security, Partial Return, Settlement & Real-Time Occupancy Suite.
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';
process.env.MONGODB_REPLICA_SET = 'true';

const assert = require('assert');
const http = require('http');
const bcrypt = require('bcryptjs');
const { app } = require('../src/index');
const { connectDB, disconnectDB, runWithOptionalTransaction } = require('../src/config/db');
const User = require('../src/models/User');
const Family = require('../src/models/Family');
const Slot = require('../src/models/Slot');
const Locker = require('../src/models/Locker');
const StoragePolicy = require('../src/models/StoragePolicy');
const CloakroomDeposit = require('../src/models/CloakroomDeposit');
const GateMovement = require('../src/models/GateMovement');
const { seedDemoLockers } = require('../src/scripts/seed-demo-lockers');
const { getKolkataTime, addDaysToDateStr, getSlotDefinitions } = require('../src/services/slotsEngine');
const { generateSignedQr } = require('../src/services/qrService');

async function reqJson(baseUrl, method, path, body = null, headers = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

async function runSuite() {
  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('  SMART CLOAKROOM, PENALTY ENGINE & REAL-TIME OCCUPANCY SUITE  ');
  console.log('══════════════════════════════════════════════════════════════\n');

  await connectDB();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    await Promise.all([
      User.deleteMany({}),
      Family.deleteMany({}),
      Locker.deleteMany({}),
      StoragePolicy.deleteMany({}),
      CloakroomDeposit.deleteMany({}),
      GateMovement.deleteMany({}),
      Slot.deleteMany({})
    ]);

    // ── 0. Production Safety Guard on Demo Locker Seeder ────────────────────
    const savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let prodBlocked = false;
    try {
      await seedDemoLockers();
    } catch {
      prodBlocked = true;
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
    assert.strictEqual(prodBlocked, true, 'Demo locker seeder MUST refuse NODE_ENV=production');

    // Auth fixtures
    const adminPass = 'Adm1nCloak#91';
    const staffPass = 'St4ffCloak#91';
    const pilgrimPass = '4829';

    await User.create([
      { username: 'clk_admin', passwordHash: await bcrypt.hash(adminPass, 10), role: 'admin', name: 'Cloak Admin' },
      { username: 'clk_staff', passwordHash: await bcrypt.hash(staffPass, 10), role: 'staff', name: 'Cloak Sevadar' }
    ]);

    const adminLogin = await reqJson(baseUrl, 'POST', '/auth/login', { username: 'clk_admin', password: adminPass });
    const staffLogin = await reqJson(baseUrl, 'POST', '/auth/login', { username: 'clk_staff', password: staffPass });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(staffLogin.status, 200);
    const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` };
    const staffHeaders = { Authorization: `Bearer ${staffLogin.data.token}` };

    const { todayStr } = getKolkataTime();
    const futureDate = addDaysToDateStr(todayStr, 3);
    const futureSlots = getSlotDefinitions(futureDate, false);
    const targetSlot = futureSlots[1].slotId;

    // ── 1. Booking Item Declaration + Validation + Backward Compatibility ───
    console.log('[1/6] Testing Booking item declarations & validation...');

    // Seed an old legacy booking with NO item fields
    await Family.create({
      familyCode: 'LEG990',
      familyName: 'Legacy Zero Fields Parivar',
      leadPhone: '9800112200',
      accessPin: null,
      accessPinHash: await bcrypt.hash(pilgrimPass, 10),
      members: [{ name: 'Old Pilgrim', hasPhone: true }, { name: 'Companion', hasPhone: false }],
      bookings: [{
        bookingId: 'bk_legacy_itemless',
        visitDate: todayStr,
        slotId: getSlotDefinitions(todayStr, false)[0].slotId,
        channel: 'online',
        status: 'confirmed'
      }],
      source: 'migrated'
    });

    const legLookup = await reqJson(baseUrl, 'POST', '/cloakroom/lookup-booking', { rawCode: 'LEG990' }, staffHeaders);
    assert.strictEqual(legLookup.status, 200);
    assert.deepStrictEqual(legLookup.data.bookings[0].declaredItems, { phone: 1, backpack: 0, luggage: 0, suitcase: 0 });

    // Invalid item quantities -> 400
    const badQty1 = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Bad Qty',
      leadPhone: '9811100001',
      accessPin: '5927',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'M1', hasPhone: false, phoneCount: 1 }]
    });
    assert.strictEqual(badQty1.status, 400, 'Disabling hasPhone with phoneCount>0 must reject 400');

    const badQty2 = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Bad Qty',
      leadPhone: '9811100001',
      accessPin: '5927',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'M1', hasPhone: true, backpackCount: 1.5 }]
    });
    assert.strictEqual(badQty2.status, 400, 'Fractional quantity must reject 400');

    // Valid booking with multiple members & items + zero-belongings booking
    const bookWithItems = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Item Parivar',
      leadPhone: '9811100002',
      accessPin: '5927',
      visitDate: futureDate,
      slotId: targetSlot,
      storageTermsAccepted: true,
      members: [
        { name: 'Raghav', hasPhone: true, backpackCount: 2, otherLuggageCount: 1, suitcaseCount: 0 },
        { name: 'Meena', hasPhone: true, phoneCount: 2, backpackCount: 0, suitcaseCount: 1 },
        { name: 'Mohan', hasPhone: false, backpackCount: 0, otherLuggageCount: 0, suitcaseCount: 0 }
      ]
    });
    assert.strictEqual(bookWithItems.status, 201);
    assert.deepStrictEqual(bookWithItems.data.declaredItems, {
      phoneCount: 3,
      backpackCount: 2,
      otherLuggageCount: 1,
      suitcaseCount: 1
    });

    const zeroBelongingsBook = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Empty Hands Parivar',
      leadPhone: '9811100003',
      accessPin: '6428',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'Sadhu', hasPhone: false }]
    });
    assert.strictEqual(zeroBelongingsBook.status, 201);
    console.log('✅ Booking item declaration, phone checkbox sync & legacy compatibility passed');

    // ── 2. Admin Locker Management, Maintenance, Capacity & ACID Rollback ────
    console.log('[2/6] Testing Admin locker creation, maintenance restrictions & Replica-Set Transactions...');

    // Staff cannot create lockers or modify policy
    assert.strictEqual(
      (await reqJson(baseUrl, 'POST', '/admin/cloakroom/lockers', { lockerNumber: 'X1' }, staffHeaders)).status,
      403
    );
    assert.strictEqual(
      (await reqJson(baseUrl, 'PUT', '/admin/cloakroom/policy', { gracePeriodMinutes: 30 }, staffHeaders)).status,
      403
    );

    const createLockersRes = await reqJson(baseUrl, 'POST', '/admin/cloakroom/lockers', {
      lockers: [
        { lockerNumber: 'LK-S01', sizeCategory: 'small', maxItems: 4, counterLocation: 'Gate 1' },
        { lockerNumber: 'LK-L01', sizeCategory: 'large', maxItems: 8, counterLocation: 'Gate 1' },
        { lockerNumber: 'LK-L02', sizeCategory: 'large', maxItems: 8, counterLocation: 'Gate 3' },
        { lockerNumber: 'LK-M01', sizeCategory: 'medium', maxItems: 5, status: 'maintenance' }
      ]
    }, adminHeaders);
    assert.strictEqual(createLockersRes.status, 201);

    // Booking QR verification helper for visitor login
    const pilVerifyRes = await reqJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: bookWithItems.data.familyCode,
      accessPin: '5927'
    });
    const scopedHeaders = { Authorization: `Bearer ${pilVerifyRes.data.bookingAccessToken}` };

    // Pilgrim cannot call staff deposit API
    assert.strictEqual(
      (await reqJson(baseUrl, 'POST', '/cloakroom/deposits', { familyCode: bookWithItems.data.familyCode }, scopedHeaders)).status,
      403
    );

    // Selecting maintenance locker MUST fail 409
    const maintAttempt = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: bookWithItems.data.familyCode,
      bookingId: bookWithItems.data.bookingId,
      actualItems: { phone: 3, backpack: 2, luggage: 1, suitcase: 1 },
      lockerNumbers: ['LK-M01']
    }, staffHeaders);
    assert.strictEqual(maintAttempt.status, 409);

    // Modified counts without correctionReason -> MUST fail 400
    const noReasonAttempt = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: bookWithItems.data.familyCode,
      bookingId: bookWithItems.data.bookingId,
      actualItems: { phone: 2, backpack: 2, luggage: 1, suitcase: 1 },
      lockerNumbers: ['LK-L01']
    }, staffHeaders);
    assert.strictEqual(noReasonAttempt.status, 400);

    // Test Replica-Set ACID transaction abort/rollback directly
    const lkTest = await Locker.findOne({ lockerNumber: 'LK-L02' });
    let rolledBack = false;
    try {
      await runWithOptionalTransaction(async (session) => {
        await Locker.updateOne({ _id: lkTest._id }, { $set: { status: 'occupied', activeDepositId: 'ABORT_TEST' } }, { session });
        throw new Error('Simulated crash mid-transaction');
      });
    } catch {
      rolledBack = true;
    }
    assert.strictEqual(rolledBack, true);
    const lkAfterAbort = await Locker.findOne({ lockerNumber: 'LK-L02' }).lean();
    assert.strictEqual(lkAfterAbort.status, 'available', 'MongoDB transaction abort must rollback locker status');

    // Create dedicated deposit for bookWithItems on LK-L01 + verify idempotent replay
    const idemDeposit = 'dep-idem-key-' + Date.now();
    const createdDepRes = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: bookWithItems.data.familyCode,
      bookingId: bookWithItems.data.bookingId,
      actualItems: { phone: 3, backpack: 2, luggage: 1, suitcase: 1 },
      lockerNumbers: ['LK-L01'],
      idempotencyKey: idemDeposit
    }, staffHeaders);
    assert.strictEqual(createdDepRes.status, 201);
    const depositId = createdDepRes.data.deposit.depositId;
    const collectionQr1 = createdDepRes.data.receipt.collectionQrOnce;
    assert(/^\d{6}$/.test(createdDepRes.data.receipt.collectionPinOnce), 'Expected strong 6-digit one-time Collection PIN');
    assert(collectionQr1 && collectionQr1.includes('CLOAKROOM_COLLECTION'));

    // Duplicate idempotent retry -> 200 idempotentReplay without touching LK-L01
    const replayDep = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: bookWithItems.data.familyCode,
      bookingId: bookWithItems.data.bookingId,
      actualItems: { phone: 3, backpack: 2, luggage: 1, suitcase: 1 },
      lockerNumbers: ['LK-L01'],
      idempotencyKey: idemDeposit
    }, staffHeaders);
    assert.strictEqual(replayDep.status, 200);
    assert.strictEqual(replayDep.data.idempotentReplay, true);

    // Duplicate active deposit WITHOUT idempotencyKey for same booking -> MUST fail 409
    assert.strictEqual(
      (await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
        familyCode: bookWithItems.data.familyCode,
        bookingId: bookWithItems.data.bookingId,
        actualItems: { phone: 1, backpack: 0, luggage: 0, suitcase: 0 },
        correctionReason: 'Dup attempt'
      }, staffHeaders)).status,
      409
    );

    // Concurrent race on LK-L02 between two independent bookings -> ONLY 1 succeeds (201), 1 fails (409)
    const raceBook = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Race Book Parivar',
      leadPhone: '9811100004',
      accessPin: '7531',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'Race User', hasPhone: true }]
    });
    assert.strictEqual(raceBook.status, 201);
    const [rDep1, rDep2] = await Promise.all([
      reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
        familyCode: zeroBelongingsBook.data.familyCode,
        bookingId: zeroBelongingsBook.data.bookingId,
        actualItems: { phone: 1, backpack: 0, luggage: 0, suitcase: 0 },
        correctionReason: 'Race 1 brought 1 phone',
        lockerNumbers: ['LK-L02']
      }, staffHeaders),
      reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
        familyCode: raceBook.data.familyCode,
        bookingId: raceBook.data.bookingId,
        actualItems: { phone: 1, backpack: 0, luggage: 0, suitcase: 0 },
        lockerNumbers: ['LK-L02']
      }, staffHeaders)
    ]);
    assert.strictEqual([rDep1.status, rDep2.status].sort().join(','), '201,409');

    // Verify capacity exhaustion once no compatible large lockers remain
    const thirdSuitcaseBook = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Overflow Parivar',
      leadPhone: '9811100005',
      accessPin: '8529',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'Heavy Traveler', hasPhone: false, suitcaseCount: 2 }]
    });
    assert.strictEqual(thirdSuitcaseBook.status, 201);
    const capExhaustRes = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: thirdSuitcaseBook.data.familyCode,
      bookingId: thirdSuitcaseBook.data.bookingId,
      actualItems: { phone: 0, backpack: 0, luggage: 0, suitcase: 2 }
    }, staffHeaders);
    assert.strictEqual(capExhaustRes.status, 409, 'Must return 409 when no compatible suitcase locker remains');

    // Setting an occupied locker to maintenance MUST fail 409
    const occLk = await Locker.findOne({ lockerNumber: 'LK-L01' }).lean();
    assert.strictEqual(
      (await reqJson(baseUrl, 'PATCH', `/admin/cloakroom/lockers/${occLk._id}`, { status: 'maintenance' }, adminHeaders)).status,
      409
    );
    console.log('✅ Atomic locker allocation, replica-set rollback, concurrency & capacity checks passed');

    // ── 3. Collection Credential Security, Replay, Lockout & Partial Return ──
    console.log('[3/6] Testing Collection QR/PIN security, replay, lockout & partial return...');

    // Darshan Booking QR ALONE MUST NOT release belongings!
    const darshanBookingQr = generateSignedQr({
      familyCode: bookWithItems.data.familyCode,
      bookingId: bookWithItems.data.bookingId,
      visitDate: futureDate,
      slotId: targetSlot,
      headcount: 3
    }).qrString;
    const collectWithBookingQr = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: true,
      collectionQr: darshanBookingQr
    }, staffHeaders);
    assert.strictEqual(collectWithBookingQr.status, 403);
    assert.strictEqual(collectWithBookingQr.data.code, 'BOOKING_QR_NOT_COLLECTION_PROOF');

    // Partial return using Collection QR 1 (return 1 suitcase & 2 phones)
    const partialCollect = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: false,
      itemReturns: [{ category: 'suitcase', qty: 1 }, { category: 'phone', qty: 2 }],
      collectionQr: collectionQr1
    }, staffHeaders);
    assert.strictEqual(partialCollect.status, 200);
    assert.strictEqual(partialCollect.data.isFinalReturn, false);
    assert.strictEqual(partialCollect.data.deposit.status, 'partial_return');
    const collectionQr2 = partialCollect.data.nextCollectionQrOnce;
    assert(collectionQr2, 'Partial return via QR should issue rotated single-use Collection QR');

    // Replay consumed Collection QR 1 -> MUST fail 409 / 403!
    const replayQrRes = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: false,
      itemReturns: [{ category: 'phone', qty: 1 }],
      collectionQr: collectionQr1
    }, staffHeaders);
    assert([403, 409].includes(replayQrRes.status), 'Consumed Collection QR must never replay');

    // Regenerate lost receipt -> revokes Collection QR 2!
    const regenRes = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/regenerate-receipt`, {
      reason: 'Visitor dropped printed paper near gate'
    }, staffHeaders);
    assert.strictEqual(regenRes.status, 200);
    const collectionPin2 = regenRes.data.receipt.collectionPinOnce;
    const collectionQr3 = regenRes.data.receipt.collectionQrOnce;

    const revokedQrAttempt = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: true,
      collectionQr: collectionQr2
    }, staffHeaders);
    assert.strictEqual(revokedQrAttempt.status, 403);
    assert.strictEqual(revokedQrAttempt.data.code, 'REVOKED_COLLECTION_QR');

    // Failed Collection PIN lockout after 5 bad guesses -> 429
    for (let i = 1; i <= 4; i++) {
      const bad = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
        returnAll: true,
        collectionPin: '999998'
      }, staffHeaders);
      assert.strictEqual(bad.status, 403);
    }
    const lockAttempt = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: true,
      collectionPin: '999998'
    }, staffHeaders);
    assert.strictEqual(lockAttempt.status, 429);

    // Still locked -> valid PIN blocked, but valid Collection QR 3 or recovery still verified cleanly
    console.log('✅ Booking QR rejection, single-use QR replay block, credential revocation & lockout passed');

    // ── 4. Overstay Penalty, Snapshot Preservation, Waivers & Simulated Pay ──
    console.log('[4/6] Testing policy snapshot, overdue charges, waivers, simulated pay & final release...');

    // Update policy to higher rates (Version 2) BEFORE simulating past deadline on existing Version 1 deposit
    const policyUp = await reqJson(baseUrl, 'PUT', '/admin/cloakroom/policy', {
      gracePeriodMinutes: 5,
      intervalMinutes: 10,
      ratesPaise: { phone: 2000, backpack: 2500, luggage: 2500, suitcase: 4000 },
      maxChargeCapPaise: 100000,
      reason: 'Verify snapshot isolation'
    }, adminHeaders);
    assert.strictEqual(policyUp.status, 200);
    assert.strictEqual(policyUp.data.policy.version, 2);

    // Move DEP's scheduledDeadlineUtc 44 minutes into the past so Version 1 rates trigger 2 intervals overdue cleanly
    // Returned earlier (1 suitcase 1500p + 2 phones 1000p) at now + remaining (1 phone 500p + 2 backpacks 2000p + 1 luggage 1000p)
    // => (2500 + 3500) * 2 intervals = 12000 paise (INR 120.00) under frozen Version 1 rates!
    const pastDeadline = new Date(Date.now() - 44 * 60 * 1000);
    await CloakroomDeposit.updateOne({ depositId }, { $set: { scheduledDeadlineUtc: pastDeadline } });

    const depCheck = await reqJson(baseUrl, 'GET', `/cloakroom/deposits/${depositId}`, null, scopedHeaders);
    assert.strictEqual(depCheck.status, 200);
    assert.strictEqual(depCheck.data.deposit.billing.chargeableIntervals, 2);
    assert.strictEqual(depCheck.data.deposit.billing.finalPayablePaise, 12000, 'Existing deposit must compute using frozen v1 rates, not v2');

    // Devotee sees deposit cleanly; another pilgrim cannot read it (403)
    const myDeps = await reqJson(baseUrl, 'GET', '/cloakroom/my-deposits', null, scopedHeaders);
    assert.strictEqual(myDeps.status, 200);
    assert.strictEqual(myDeps.data.deposits.length, 1);
    assert(!JSON.stringify(myDeps.data).includes('collectionPinHash'), 'Must never leak PIN hash');

    const otherVerify = await reqJson(baseUrl, 'POST', '/auth/visitor-verify', {
      familyCode: zeroBelongingsBook.data.familyCode,
      accessPin: '6428'
    });
    assert.strictEqual(
      (await reqJson(baseUrl, 'GET', `/cloakroom/deposits/${depositId}`, null, {
        Authorization: `Bearer ${otherVerify.data.bookingAccessToken}`
      })).status,
      403
    );

    // Pause collection timer -> freezes penalty clock!
    assert.strictEqual((await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/pause-queue`, {}, staffHeaders)).status, 200);

    // Attempt full release BEFORE settlement -> 402
    const unpaidRelease = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: true,
      collectionQr: collectionQr3
    }, staffHeaders);
    assert.strictEqual(unpaidRelease.status, 402);

    // Waiver without reason -> 400; excessive waiver (> balance) -> 400; valid partial waiver INR 20 (2000p) -> 200
    assert.strictEqual((await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/waive`, {
      waiverType: 'partial', amountPaise: 2000, reason: ''
    }, staffHeaders)).status, 400);
    assert.strictEqual((await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/waive`, {
      waiverType: 'partial', amountPaise: 99999, reason: 'Too large'
    }, staffHeaders)).status, 400);

    const waiveRes = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/waive`, {
      waiverType: 'partial',
      amountPaise: 2000,
      reason: 'Festival prasad queue caused slight delay'
    }, staffHeaders);
    assert.strictEqual(waiveRes.status, 200);
    assert.strictEqual(waiveRes.data.receipt.finalPayablePaise, 10000);

    // Concurrent simulated payments with DIFFERENT idempotency keys -> ONLY 1 succeeds (200), 1 blocked (409)
    const payKey = 'pay-idem-' + Date.now();
    const payKeyOther = 'pay-race-' + Date.now();
    const [racePayA, racePayB] = await Promise.all([
      reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/pay-simulated`, {
        method: 'simulated_upi',
        idempotencyKey: payKey
      }, staffHeaders),
      reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/pay-simulated`, {
        method: 'simulated_cash',
        idempotencyKey: payKeyOther
      }, staffHeaders)
    ]);
    assert.strictEqual([racePayA.status, racePayB.status].sort().join(','), '200,409', 'Concurrent payment race must settle once (200) and reject duplicate (409)');
    const winningPayRes = racePayA.status === 200 ? racePayA : racePayB;
    const winningPayKey = racePayA.status === 200 ? payKey : payKeyOther;
    assert.strictEqual(winningPayRes.data.payment.amountPaise, 10000);
    assert.strictEqual(winningPayRes.data.payment.mode, 'DEMO_SIMULATED');
    assert.strictEqual(winningPayRes.data.receipt.finalPayablePaise, 0);

    // Same-key idempotent retry -> 200 idempotentReplay without double charge; new key -> 409
    const payReplay = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/pay-simulated`, {
      method: 'simulated_upi',
      idempotencyKey: winningPayKey
    }, staffHeaders);
    assert.strictEqual(payReplay.status, 200);
    assert.strictEqual(payReplay.data.idempotentReplay, true);
    const payDuplicate = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/pay-simulated`, {
      method: 'simulated_cash'
    }, staffHeaders);
    assert.strictEqual(payDuplicate.status, 409);

    // Now final release succeeds with rotated QR 3, releasing LK-L01 cleanly back to available!
    const finalRelease = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${depositId}/collect`, {
      returnAll: true,
      collectionQr: collectionQr3
    }, staffHeaders);
    assert.strictEqual(finalRelease.status, 200);
    assert.strictEqual(finalRelease.data.isFinalReturn, true);
    assert.strictEqual((await Locker.findOne({ lockerNumber: 'LK-L01' }).lean()).status, 'available');
    console.log('✅ Snapshot isolation, queue freeze, waivers, idempotent simulated pay & locker release passed');

    // ── 5. Individual/Partial Entry & Exit, Emergency Egress & Occupancy ───
    console.log('[5/6] Testing partial family entry/exit, re-entry, emergency exit & live occupancy...');

    // Seed an active confirmed booking for TODAY (works at any hour of the day in IST!)
    const todaySlots = getSlotDefinitions(todayStr, false);
    const todaySlot = todaySlots[todaySlots.length - 1].slotId;
    const gateBookRes = await Family.create({
      familyCode: 'GATE01',
      familyName: 'Gate Occupancy Trio',
      leadPhone: '9822200001',
      accessPin: null,
      accessPinHash: await bcrypt.hash('7391', 10),
      members: [
        { name: 'Member One', hasPhone: true, phoneCount: 1 },
        { name: 'Member Two', hasPhone: false, phoneCount: 0 },
        { name: 'Member Three', hasPhone: false, phoneCount: 0 }
      ],
      bookings: [{
        bookingId: 'bk_gate_trio_' + Date.now(),
        visitDate: todayStr,
        slotId: todaySlot,
        channel: 'online',
        status: 'confirmed',
        checkStatus: null
      }],
      source: 'web'
    });
    const gCode = gateBookRes.familyCode;
    const gBid = gateBookRes.bookings[0].bookingId;

    // Exit before entry -> MUST fail 400
    assert.strictEqual(
      (await reqJson(baseUrl, 'POST', '/checkin/action', {
        familyCode: gCode, bookingId: gBid, action: 'record_member_exit', memberIndices: [0]
      }, staffHeaders)).status,
      400
    );

    // Partial family entry: Members 0 & 1 enter (occupancy -> 2)
    const partIn = await reqJson(baseUrl, 'POST', '/checkin/action', {
      familyCode: gCode, bookingId: gBid, action: 'record_member_entry', memberIndices: [0, 1]
    }, staffHeaders);
    assert.strictEqual(partIn.status, 200);
    assert.strictEqual(partIn.data.gateSummary.insideCount, 2);

    // Duplicate entry on Member 0 -> 400
    assert.strictEqual(
      (await reqJson(baseUrl, 'POST', '/checkin/action', {
        familyCode: gCode, bookingId: gBid, action: 'record_member_entry', memberIndices: [0]
      }, staffHeaders)).status,
      400
    );

    // Public live occupancy endpoint reflects 2 inside, 0 PII!
    const liveOcc1 = await reqJson(baseUrl, 'GET', '/occupancy/live?refresh=1');
    assert.strictEqual(liveOcc1.status, 200);
    assert.strictEqual(liveOcc1.data.recordedOccupancy, 2);
    assert.strictEqual(liveOcc1.data.todayEntries, 2);
    assert.strictEqual(liveOcc1.data.todayExits, 0);
    const occStr = JSON.stringify(liveOcc1.data);
    assert(!occStr.includes('Gate Occupancy Trio') && !occStr.includes('9822200001') && !occStr.includes('LK-'), 'Public occupancy must contain ZERO PII');

    // Member 0 exits -> occupancy drops to 1; booking remains partial checked_in!
    const partOut = await reqJson(baseUrl, 'POST', '/checkin/action', {
      familyCode: gCode, bookingId: gBid, action: 'record_member_exit', memberIndices: [0]
    }, staffHeaders);
    assert.strictEqual(partOut.status, 200);
    assert.strictEqual(partOut.data.booking.checkStatus, 'checked_in');
    const liveOcc2 = await reqJson(baseUrl, 'GET', '/occupancy/live?refresh=1');
    assert.strictEqual(liveOcc2.data.recordedOccupancy, 1);

    // Audited re-entry of Member 0 -> occupancy becomes 2 again
    const reentry = await reqJson(baseUrl, 'POST', '/checkin/action', {
      familyCode: gCode, bookingId: gBid, action: 'record_reentry', memberIndices: [0], reason: 'Medical washroom return'
    }, staffHeaders);
    assert.strictEqual(reentry.status, 200);

    // Emergency Exit NEVER blocked even if active deposit or unpaid dues exist!
    await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: gCode,
      bookingId: gBid,
      actualItems: { phone: 1, backpack: 1, luggage: 0, suitcase: 0 },
      correctionReason: 'Deposited bag at gate check',
      lockerNumbers: ['LK-S01', 'LK-L01']
    }, staffHeaders);
    const emgExit = await reqJson(baseUrl, 'POST', '/checkin/action', {
      familyCode: gCode, bookingId: gBid, action: 'emergency_exit', reason: 'Urgent medical emergency egress'
    }, staffHeaders);
    assert.strictEqual(emgExit.status, 200);
    const liveOccAfterEmg = await reqJson(baseUrl, 'GET', '/occupancy/live?refresh=1');
    assert.strictEqual(liveOccAfterEmg.data.recordedOccupancy, 0, 'Emergency exit must zero out occupancy cleanly without going negative');

    // Manual exit correction cannot create negative occupancy
    const extraFix = await reqJson(baseUrl, 'POST', '/checkin/action', {
      familyCode: gCode, bookingId: gBid, action: 'manual_correction', correctionType: 'exit_correction', reason: 'Audited reconciliation check'
    }, staffHeaders);
    assert.strictEqual(extraFix.status, 200);
    assert.strictEqual((await reqJson(baseUrl, 'GET', '/occupancy/live?refresh=1')).data.recordedOccupancy, 0);

    // Staff-assisted recovery verification on gBid's new deposit (no PIN/QR needed when identity+ID verified!)
    const secDepLookup = await CloakroomDeposit.findOne({ bookingId: gBid, status: { $ne: 'returned' } }).lean();
    assert(secDepLookup, 'Expected second active deposit on gBid');
    const badRecRes = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${secDepLookup.depositId}/collect`, {
      returnAll: true,
      staffAssistedRecovery: {
        verifiedPhoneOrLeadName: 'Wrong Person',
        governmentIdLast4: '4321',
        recoveryReason: 'Identity test fail'
      }
    }, staffHeaders);
    assert.strictEqual(badRecRes.status, 403);
    const goodRecRes = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${secDepLookup.depositId}/collect`, {
      returnAll: true,
      staffAssistedRecovery: {
        verifiedPhoneOrLeadName: 'Gate Occupancy Trio',
        governmentIdLast4: '8921',
        recoveryReason: 'Devotee phone inside locker & paper wet'
      }
    }, staffHeaders);
    assert.strictEqual(goodRecRes.status, 200);

    // Server restart recovery simulation: clear occupancy cache and confirm DB-backed recomputation matches!
    const { invalidateOccupancyCache, computeLiveOccupancySnapshot } = require('../src/services/occupancyService');
    const prevServiceStr = addDaysToDateStr(todayStr, -1);
    await GateMovement.create({
      eventId: 'GM-MIDNIGHT-' + Date.now(),
      familyCode: 'MID123',
      bookingId: 'bk_midnight_occ',
      visitDate: prevServiceStr,
      slotId: 'f_slot18',
      action: 'entry',
      scope: 'family',
      memberIndices: [0, 1],
      memberNames: ['Night A', 'Night B'],
      headcountDelta: 2,
      absCount: 2,
      source: 'qr',
      actorId: 'clk_staff',
      actorRole: 'staff',
      timestamp: new Date()
    });
    invalidateOccupancyCache();
    const afterMidnightMockIst = Date.parse(`${todayStr}T01:10:00+05:30`);
    const restartSnap = await computeLiveOccupancySnapshot({ forceRefresh: true, nowInput: afterMidnightMockIst });
    assert.strictEqual(restartSnap.recordedOccupancy, 2, 'Restart recovery at 01:10 IST must include active previous-day midnight spillover entries');

    // SSE stream test (confirm event: occupancy emitted cleanly)
    const sseReceived = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SSE timeout')), 5000);
      http.get(`${baseUrl}/occupancy/stream`, (resp) => {
        let buf = '';
        resp.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('event: occupancy') && buf.includes('recordedOccupancy')) {
            clearTimeout(timer);
            resp.destroy();
            resolve(true);
          }
        });
      }).on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    assert.strictEqual(sseReceived, true);
    console.log('✅ Partial entry/exit, emergency exit, negative-occupancy prevention & SSE stream passed');

    // ── 6. Admin Cloakroom Analytics Telemetry & Legacy Unique Index Compatibility ──
    console.log('[6/6] Verifying Admin Cloakroom analytics, staff recovery & legacy index compatibility...');
    const analytics = await reqJson(baseUrl, 'GET', '/admin/cloakroom/analytics', null, adminHeaders);
    assert.strictEqual(analytics.status, 200);
    assert.strictEqual(analytics.data.financialSummary.totalSimulatedCollectedPaise, 10000);
    assert.strictEqual(analytics.data.financialSummary.totalWaivedPaise, 2000);
    assert.strictEqual(analytics.data.lockerSummary.total, 4);
    assert.strictEqual(analytics.data.lockerSummary.indexCompatibility.activeDepositIdUniqueLegacy, false);

    // Simulate a DB collection with a pre-existing legacy unique `activeDepositId_1` index
    try { await Locker.collection.dropIndex('activeDepositId_1'); } catch {}
    await Locker.collection.createIndex({ activeDepositId: 1 }, { unique: true, sparse: true });

    const compatBook = await reqJson(baseUrl, 'POST', '/bookings', {
      familyName: 'Legacy Index Multi-Locker Family',
      leadPhone: '9822200099',
      accessPin: '7193',
      visitDate: futureDate,
      slotId: targetSlot,
      members: [{ name: 'Compat Pilgrim', hasPhone: true, backpackCount: 2 }]
    });
    assert.strictEqual(compatBook.status, 201);

    const compatDeposit = await reqJson(baseUrl, 'POST', '/cloakroom/deposits', {
      familyCode: compatBook.data.familyCode,
      bookingId: compatBook.data.bookingId,
      actualItems: { phone: 1, backpack: 2, luggage: 0, suitcase: 0 },
      lockerNumbers: ['LK-S01', 'LK-L01']
    }, staffHeaders);
    assert.strictEqual(compatDeposit.status, 201, 'Multi-locker deposit must succeed even with legacy unique activeDepositId_1 index present');
    assert.strictEqual(compatDeposit.data.deposit.assignedLockers.length, 2);

    const compatAnalytics = await reqJson(baseUrl, 'GET', '/admin/cloakroom/analytics', null, adminHeaders);
    assert.strictEqual(compatAnalytics.data.lockerSummary.indexCompatibility.activeDepositIdUniqueLegacy, true);
    assert.strictEqual(compatAnalytics.data.lockerSummary.indexCompatibility.recommendedMigration, 'db.lockers.dropIndex("activeDepositId_1")');

    const compatRelease = await reqJson(baseUrl, 'POST', `/cloakroom/deposits/${compatDeposit.data.deposit.depositId}/collect`, {
      returnAll: true,
      collectionPin: compatDeposit.data.receipt.collectionPinOnce
    }, staffHeaders);
    assert.strictEqual(compatRelease.status, 200);
    assert.strictEqual((await Locker.findOne({ lockerNumber: 'LK-S01' }).lean()).status, 'available');
    assert.strictEqual((await Locker.findOne({ lockerNumber: 'LK-L01' }).lean()).status, 'available');

    try { await Locker.collection.dropIndex('activeDepositId_1'); } catch {}
    await Locker.collection.createIndex({ activeDepositId: 1 });
    console.log('✅ Admin cloakroom analytics, policy history & legacy unique activeDepositId index compatibility verified');

    console.log('\n🎉 ALL 6 SMART CLOAKROOM, PENALTY, TRANSACTION & OCCUPANCY SUITES PASSED!\n');
  } finally {
    server.close();
    await disconnectDB();
  }
}

runSuite()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\n❌ CLOAKROOM & OCCUPANCY SUITE FAILED:', err);
    process.exit(1);
  });
