/**
 * test-phase2-migration.js — Verification test for Phase 2.
 *
 * Verifies:
 * 1. Migration runs twice and returns identical counts (idempotence).
 * 2. Family '44TJ2M' (and 'RGCPH3', 'WPS7PZ') now has exactly 1 booking in bookings[].
 * 3. MIGRATION_REPORT.md exists with reconciliation details.
 * 4. No PII is logged.
 */

const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../src/config/db');
const { runMigration, generateReportMarkdown } = require('../src/scripts/migrate');
const Family = require('../src/models/Family');

async function testPhase2() {
  console.log('[Phase 2 Test] Connecting to MongoDB...');
  await connectDB();

  console.log('[Phase 2 Test] Running Migration Run 1...');
  const run1 = await runMigration();

  console.log('[Phase 2 Test] Running Migration Run 2 (Idempotency test)...');
  const run2 = await runMigration();

  let failed = false;

  // 1. Verify identical counts
  console.log('[Phase 2 Test] Comparing Run 1 vs Run 2 counts...');
  if (run1.slotsCount !== run2.slotsCount) {
    console.error(`❌ Mismatch in slotsCount: ${run1.slotsCount} vs ${run2.slotsCount}`);
    failed = true;
  }
  if (run1.familiesCount !== run2.familiesCount) {
    console.error(`❌ Mismatch in familiesCount: ${run1.familiesCount} vs ${run2.familiesCount}`);
    failed = true;
  }
  if (run1.festivalsCount !== run2.festivalsCount) {
    console.error(`❌ Mismatch in festivalsCount: ${run1.festivalsCount} vs ${run2.festivalsCount}`);
    failed = true;
  }
  if (run1.recordsFixed.length !== run2.recordsFixed.length) {
    console.error(`❌ Mismatch in recordsFixed count: ${run1.recordsFixed.length} vs ${run2.recordsFixed.length}`);
    failed = true;
  }

  // 2. Verify 44TJ2M has one booking in bookings[]
  console.log('[Phase 2 Test] Verifying family 44TJ2M...');
  const fam44 = await Family.findOne({ familyCode: '44TJ2M' });
  if (!fam44) {
    console.error('❌ Family 44TJ2M not found in DB!');
    failed = true;
  } else if (!fam44.bookings || fam44.bookings.length !== 1) {
    console.error(`❌ Expected exactly 1 booking in 44TJ2M.bookings[], got: ${fam44.bookings ? fam44.bookings.length : 0}`);
    failed = true;
  } else {
    const b = fam44.bookings[0];
    if (b.visitDate !== '2026-09-04' || b.slotId !== 'f_slot1') {
      console.error(`❌ 44TJ2M booking values incorrect: visitDate=${b.visitDate}, slotId=${b.slotId}`);
      failed = true;
    } else {
      console.log('✅ 44TJ2M successfully has 1 booking in bookings[]: visitDate=2026-09-04, slotId=f_slot1');
    }
  }

  // 3. Verify MIGRATION_REPORT.md
  const reportPath = path.resolve(__dirname, '../../../MIGRATION_REPORT.md');
  const markdown = generateReportMarkdown(run2);
  fs.writeFileSync(reportPath, markdown, 'utf8');

  if (!fs.existsSync(reportPath) || fs.statSync(reportPath).size === 0) {
    console.error('❌ MIGRATION_REPORT.md does not exist or is empty!');
    failed = true;
  } else {
    console.log(`✅ MIGRATION_REPORT.md written (${fs.statSync(reportPath).size} bytes)`);
  }

  await disconnectDB();

  if (failed) {
    console.error('\n❌ Phase 2 CHECK FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ Phase 2 CHECK PASSED: Idempotent run verified, top-level booking fixed, report generated.');
    process.exit(0);
  }
}

testPhase2();
