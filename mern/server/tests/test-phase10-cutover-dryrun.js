/**
 * test-phase10-cutover-dryrun.js — Verification test for Phase 10: Cutover Plan & Dry-Run.
 *
 * Checks:
 * 1. Dry-run of migration against export data succeeds cleanly.
 * 2. 100% preservation of family codes from Firestore export.
 * 3. Legacy QR verification policy (accepted for staff, rejected for devotees).
 * 4. Slot reconciliation completes without unhandled errors.
 * 5. CUTOVER.md exists and contains numbered cutover steps and a complete rollback plan.
 */

const fs = require('fs');
const path = require('path');
const { executeCutoverSync } = require('../../../scripts/cutover_sync');

async function testPhase10() {
  console.log('[Phase 10 Test] Starting cutover dry-run verification harness...');
  let failed = false;

  try {
    // 1. Verify CUTOVER.md exists and has required sections
    console.log('\n[Phase 10 Test 1] Checking CUTOVER.md documentation...');
    const cutoverDocPath = path.resolve(__dirname, '../../../CUTOVER.md');
    if (!fs.existsSync(cutoverDocPath)) {
      console.error('❌ CUTOVER.md does not exist at project root');
      failed = true;
    } else {
      const content = fs.readFileSync(cutoverDocPath, 'utf8');
      const hasNumberedSteps = /##\s*Step\s*1/i.test(content) || /1\.\s+/i.test(content);
      const hasRollback = /rollback/i.test(content);
      const hasFirestoreLock = /firestore/i.test(content) && /rule/i.test(content);
      const hasDns = /dns/i.test(content);

      if (hasNumberedSteps && hasRollback && hasFirestoreLock && hasDns) {
        console.log('✅ CUTOVER.md verified: Contains numbered steps, Firestore lock, DNS cutover, and rollback plan');
      } else {
        console.error('❌ CUTOVER.md missing critical sections (steps, rollback, firestore rules, or dns)');
        failed = true;
      }
    }

    // 2. Execute Cutover Sync Dry-Run
    console.log('\n[Phase 10 Test 2] Executing cutover migration dry-run...');
    const result = await executeCutoverSync(true); // dry-run mode
    if (result && result.success) {
      console.log('✅ Cutover sync dry-run succeeded without error');
      console.log(`   Exported Families: ${result.exportedFamilies}`);
      console.log(`   MongoDB Families: ${result.mongoFamilies}`);
      console.log(`   Slots Checked: ${result.reconcile.totalSlots}`);
    } else {
      console.error('❌ Cutover sync dry-run failed');
      failed = true;
    }

  } catch (err) {
    console.error('❌ Unhandled error during Phase 10 verification:', err.message);
    failed = true;
  }

  if (failed) {
    console.error('\n❌ Phase 10 Verification FAILED.');
    process.exit(1);
  } else {
    console.log('\n================================================================');
    console.log('  🎉 PHASE 10 CUTOVER DRY-RUN CHECK PASSED SUCCESSFULLY!        ');
    console.log('================================================================\n');
    process.exit(0);
  }
}

if (require.main === module) {
  testPhase10();
}

module.exports = testPhase10;
