/**
 * cutover_sync.js — Production Cutover Re-export, Migration & Verification Script.
 *
 * WHY:
 * 1. Cutover Synchronization: Allows temple administrators to re-sync any bookings
 *    created in Firestore between the initial audit and the go-live cutover window.
 * 2. Idempotency & Zero Loss: Safely upserts records into MongoDB without duplicating
 *    or overwriting existing confirmed bookings.
 * 3. Family Code Integrity: Verifies that every original 6-character family code is
 *    preserved identically so devotees can locate their reservations.
 * 4. Legacy QR Support: Validates that pre-existing paper/SMS passes continue to scan
 *    at gate terminals under staff credentials.
 */

const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../mern/server/src/config/db');
const { runMigration } = require('../mern/server/src/scripts/migrate');
const Slot = require('../mern/server/src/models/Slot');
const Family = require('../mern/server/src/models/Family');
const Festival = require('../mern/server/src/models/Festival');
const { verifyQr } = require('../mern/server/src/services/qrService');
const { reconcileSlots } = require('../mern/server/src/services/fairnessService');

async function executeCutoverSync(dryRun = false) {
  console.log('================================================================');
  console.log(`  YATRA SAHAYAK — CUTOVER SYNCHRONIZATION & DRY-RUN HARNESS     `);
  console.log(`  Mode: ${dryRun ? 'DRY RUN (No destructive changes)' : 'LIVE PRODUCTION CUTOVER'}`);
  console.log('================================================================\n');

  await connectDB();

  try {
    const exportDir = path.resolve(__dirname, '../data-export');
    const familiesExportPath = path.join(exportDir, 'families.json');

    if (!fs.existsSync(familiesExportPath)) {
      throw new Error(`Export data missing at ${familiesExportPath}. Please run python scripts/export_firestore.py first.`);
    }

    const rawExportedFamilies = JSON.parse(fs.readFileSync(familiesExportPath, 'utf8'));
    let exportedCodes;
    let exportedCount;
    if (Array.isArray(rawExportedFamilies)) {
      exportedCodes = new Set(rawExportedFamilies.map(f => (f._id || f.familyCode || '').toUpperCase().trim()));
      exportedCount = rawExportedFamilies.length;
    } else {
      exportedCodes = new Set(Object.keys(rawExportedFamilies).map(k => k.toUpperCase().trim()));
      exportedCount = Object.keys(rawExportedFamilies).length;
    }
    console.log(`[Cutover] Loaded ${exportedCount} family documents from Firestore export.`);

    // 1. Run Idempotent Migration
    console.log('\n[Step 1] Running idempotent data migration into MongoDB...');
    const migrationResults = await runMigration({ verbose: false, isDryRun: dryRun });
    console.log(`✅ Migration completed:`, migrationResults);

    // 2. Family Code Integrity Check
    console.log('\n[Step 2] Verifying 100% preservation of family codes...');
    const mongoFamilies = await Family.find({}, { familyCode: 1 });
    const mongoCodes = new Set(mongoFamilies.map(f => f.familyCode));

    let missingCodes = 0;
    for (const code of exportedCodes) {
      if (code && !mongoCodes.has(code)) {
        console.error(`❌ Missing family code in MongoDB: ${code}`);
        missingCodes++;
      }
    }

    if (missingCodes === 0) {
      console.log(`✅ All ${exportedCodes.size} family codes exist identically in MongoDB.`);
    } else {
      throw new Error(`Integrity check failed: ${missingCodes} family codes missing!`);
    }

    // 3. Backward Compatibility & Legacy QR Verification
    console.log('\n[Step 3] Verifying legacy QR verification policy...');
    let sampleCode = Array.from(exportedCodes)[0] || 'LEG123';
    
    // Staff scan of legacy raw code -> MUST SUCCEED
    const staffLegacyCheck = verifyQr(sampleCode, true);
    if (staffLegacyCheck.valid && staffLegacyCheck.isLegacy) {
      console.log(`✅ Staff scan accepts legacy code "${sampleCode}" (isLegacy=true).`);
    } else {
      throw new Error(`Legacy QR check failed for staff scan.`);
    }

    // Devotee scan of legacy raw code -> MUST BE REJECTED (prevent forgery)
    const devoteeLegacyCheck = verifyQr(sampleCode, false);
    if (!devoteeLegacyCheck.valid && devoteeLegacyCheck.error === 'LEGACY_NOT_ALLOWED') {
      console.log(`✅ Devotee scan correctly rejects unsigned legacy pass (error=LEGACY_NOT_ALLOWED).`);
    } else {
      throw new Error(`Security violation: devotee scan accepted unsigned legacy code.`);
    }

    // 4. Reconcile Slot Drift & Quotas
    console.log('\n[Step 4] Running slot reconciliation check...');
    const allSlots = await Slot.find({});
    let mismatches = 0;
    let repaired = 0;
    const discrepancies = [];

    for (const slot of allSlots) {
      const date = slot.date;
      const slotCode = slot.slotCode || slot.slotId;

      const families = await Family.find({
        bookings: {
          $elemMatch: {
            visitDate: date,
            slotId: slotCode,
            status: 'confirmed'
          }
        }
      });

      let actualConfirmedMembers = 0;
      for (const fam of families) {
        for (const b of fam.bookings || []) {
          if (b.visitDate === date && b.slotId === slotCode && b.status === 'confirmed') {
            actualConfirmedMembers += (fam.members || []).length;
          }
        }
      }

      const storedCount = slot.bookedCount || 0;
      if (storedCount !== actualConfirmedMembers) {
        mismatches++;
        discrepancies.push({
          slotId: slot.slotKey || `${date}_${slotCode}`,
          stored: storedCount,
          actual: actualConfirmedMembers,
          drift: storedCount - actualConfirmedMembers
        });

        if (!dryRun) {
          await Slot.updateOne({ _id: slot._id }, { $set: { bookedCount: actualConfirmedMembers } });
          repaired++;
        }
      }
    }

    console.log(`   Slots inspected: ${allSlots.length}`);
    console.log(`   Mismatches detected: ${mismatches}`);
    console.log(`   Slots repaired: ${repaired}`);

    console.log('\n================================================================');
    console.log(`  🎉 CUTOVER SYNCHRONIZATION ${dryRun ? 'DRY-RUN' : ''} COMPLETED SUCCESSFULLY!`);
    console.log('================================================================\n');

    return {
      success: true,
      exportedFamilies: exportedCount,
      mongoFamilies: mongoFamilies.length,
      reconcile: {
        totalSlots: allSlots.length,
        mismatches,
        repaired,
        discrepancies
      }
    };
  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  const isDryRun = process.argv.includes('--dry-run');
  executeCutoverSync(isDryRun)
    .then(() => process.exit(0))
    .catch(err => {
      console.error('❌ Cutover synchronization failed:', err.message);
      process.exit(1);
    });
}

module.exports = { executeCutoverSync };
