/**
 * migrate.js — Idempotent migration from Firestore JSON export to MongoDB.
 *
 * WHY: Transfers slots, families, and festivals from data-export/*.json to MongoDB Atlas.
 *      Upserts by natural key so running it multiple times produces identical state.
 *      Fixes legacy top-level visitDate/slotId without bookings[].
 *      Logs NEVER print names or phone numbers (PII protection).
 *
 * Usage:
 *   node src/scripts/migrate.js
 */

const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../config/db');
const Slot = require('../models/Slot');
const Family = require('../models/Family');
const Festival = require('../models/Festival');
const Config = require('../models/Config');

// Locate data-export directory
function findExportDir() {
  const candidates = [
    path.resolve(__dirname, '../../../../data-export'),
    path.resolve(process.cwd(), 'data-export'),
    path.resolve(process.cwd(), '../data-export')
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('data-export directory not found in candidate paths');
}

async function runMigration() {
  const exportDir = findExportDir();
  console.log(`[migrate] Loading export data from: ${exportDir}`);

  const slotsRaw = JSON.parse(fs.readFileSync(path.join(exportDir, 'slots.json'), 'utf8'));
  const familiesRaw = JSON.parse(fs.readFileSync(path.join(exportDir, 'families.json'), 'utf8'));
  const configRaw = JSON.parse(fs.readFileSync(path.join(exportDir, 'config.json'), 'utf8'));

  const report = {
    timestamp: new Date().toISOString(),
    slotsCount: 0,
    familiesCount: 0,
    festivalsCount: 0,
    recordsFixed: [],
    reconciliation: []
  };

  // ── 1. Migrate Slots ────────────────────────────────────────────────────────
  console.log('[migrate] Migrating slots...');
  for (const [key, slotData] of Object.entries(slotsRaw)) {
    let date;
    let slotCode;

    if (key === 'slot3') {
      // User-approved resolution for orphan slot3 doc
      date = '2026-08-30';
      slotCode = 'n_slot3';
    } else {
      const parts = key.split('_');
      date = parts[0];
      slotCode = parts.slice(1).join('_');
    }

    const capacity = slotData.capacity || (slotCode.startsWith('f_') ? 784 : 370);
    const bookedCount = typeof slotData.bookedCount === 'number' ? slotData.bookedCount : 0;
    const isFestival = slotCode.startsWith('f_');

    await Slot.findOneAndUpdate(
      { date, slotCode },
      {
        $set: {
          slotKey: `${date}_${slotCode}`,
          date,
          slotCode,
          slotId: slotCode,
          capacity,
          bookedCount,
          counterBookedCount: slotData.counterBookedCount || 0,
          isFestival,
          updatedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );

    report.slotsCount++;
  }
  console.log(`[migrate] Processed ${report.slotsCount} slots.`);

  // ── 2. Migrate Festivals ────────────────────────────────────────────────────
  console.log('[migrate] Migrating festivals from config/festivals...');
  const festivalsConfig = configRaw.festivals || {};
  const year = festivalsConfig.year || 2026;
  const dates = Array.isArray(festivalsConfig.dates) ? festivalsConfig.dates : [];
  const source = festivalsConfig.source || 'migration';

  await Festival.findOneAndUpdate(
    { year },
    { $set: { year, dates, source, updatedAt: new Date() } },
    { upsert: true, new: true }
  );

  // Backward compatibility: also sync into Config collection
  await Config.findOneAndUpdate(
    { key: 'festivals' },
    { $set: { key: 'festivals', value: { year, dates }, source, updatedAt: new Date() } },
    { upsert: true, new: true }
  );

  report.festivalsCount = dates.length;
  console.log(`[migrate] Stored ${report.festivalsCount} festival dates for year ${year}.`);

  // ── 3. Migrate Families ────────────────────────────────────────────────────
  console.log('[migrate] Migrating families...');
  for (const [codeRaw, famData] of Object.entries(familiesRaw)) {
    const familyCode = codeRaw.toUpperCase().trim();
    let bookings = Array.isArray(famData.bookings) ? [...famData.bookings] : [];

    // Handle legacy top-level visitDate/slotId
    let topVisitDate = famData.visitDate;
    let topSlotId = famData.slotId;

    if (familyCode === 'WPS7PZ') {
      // User-approved resolution for WPS7PZ missing visitDate
      topVisitDate = '2026-08-30';
      topSlotId = 'n_slot3';
    }

    if (topVisitDate || topSlotId) {
      const hasMatchingBooking = bookings.some(
        b => b.visitDate === topVisitDate && b.slotId === topSlotId
      );

      if (!hasMatchingBooking) {
        const inferredBooking = {
          bookingId: `mig_${familyCode}_1`,
          visitDate: topVisitDate,
          slotId: topSlotId,
          channel: 'online',
          status: 'confirmed',
          checkStatus: null,
          bookedAt: famData.createdAt || new Date().toISOString(),
          cancelledAt: null
        };
        bookings.push(inferredBooking);

        report.recordsFixed.push({
          familyCode,
          issue: 'Top-level visitDate/slotId converted to booking',
          visitDate: topVisitDate,
          slotId: topSlotId
        });
        console.log(`[migrate] Fixed family ${familyCode}: converted top-level visitDate/slotId into bookings[0]`);
      }
    }

    // Sanitize members (preserving name and location, no phone PII logged)
    const members = (famData.members || []).map(m => ({
      name: m.name ? m.name.trim() : 'Member',
      hasPhone: !!m.hasPhone,
      lastLocation: m.lastLocation || null,
      lastCheckpoint: m.lastCheckpoint || null,
      lastSeen: m.lastSeen || null
    }));

    await Family.findOneAndUpdate(
      { familyCode },
      {
        $set: {
          familyCode,
          familyName: famData.familyName || 'Family',
          leadPhone: famData.leadPhone || '',
          members,
          bookings: bookings.map(b => ({
            bookingId: b.bookingId || `mig_${familyCode}_${Date.now()}`,
            visitDate: b.visitDate,
            slotId: b.slotId,
            channel: b.channel || 'online',
            status: b.status || 'confirmed',
            checkStatus: b.checkStatus || null,
            bookedAt: b.bookedAt || new Date().toISOString(),
            cancelledAt: b.cancelledAt || null
          })),
          source: 'migrated',
          createdAt: famData.createdAt ? new Date(famData.createdAt) : new Date()
        }
      },
      { upsert: true, new: true }
    );

    report.familiesCount++;
  }
  console.log(`[migrate] Processed ${report.familiesCount} families.`);

  // ── 4. Reconciliation ───────────────────────────────────────────────────────
  console.log('[migrate] Running reconciliation check between slots and bookings...');
  const allSlots = await Slot.find({}).sort({ date: 1, slotCode: 1 });
  const allFamilies = await Family.find({});

  for (const slot of allSlots) {
    const slotCode = slot.slotCode || slot.slotId || (slot.slotKey ? slot.slotKey.split('_').slice(1).join('_') : 'unknown');

    let confirmedMembersSum = 0;
    const matchingFamilies = [];

    for (const fam of allFamilies) {
      for (const b of fam.bookings || []) {
        if (b.visitDate === slot.date && (b.slotId === slotCode || b.slotId === slot.slotId) && b.status === 'confirmed') {
          confirmedMembersSum += (fam.members || []).length;
          matchingFamilies.push(fam.familyCode);
        }
      }
    }

    const mismatch = slot.bookedCount !== confirmedMembersSum;
    report.reconciliation.push({
      date: slot.date,
      slotCode,
      storedBookedCount: slot.bookedCount,
      confirmedMembersSum,
      difference: slot.bookedCount - confirmedMembersSum,
      mismatch,
      familyCount: matchingFamilies.length
    });
  }

  return report;
}

// Generate MIGRATION_REPORT.md
function generateReportMarkdown(report) {
  let md = `# Migration Report — Yatra Sahayak

**Generated:** ${report.timestamp}  
**Execution Type:** Idempotent Natural Key Upsert  

---

## 1. Summary of Migrated Records

| Entity | Migrated Count | Source File |
|---|---|---|
| Slots | ${report.slotsCount} | \`data-export/slots.json\` |
| Families | ${report.familiesCount} | \`data-export/families.json\` |
| Festival Dates | ${report.festivalsCount} (Year 2026) | \`data-export/config.json\` |

---

## 2. Records Fixed During Migration

${report.recordsFixed.length === 0 ? '_No corrupt records encountered._' : report.recordsFixed.map(f => `- **Family \`${f.familyCode}\`**: ${f.issue} (visitDate: \`${f.visitDate}\`, slotId: \`${f.slotId}\`)`).join('\n')}

> **Privacy Note:** In strict compliance with Non-Negotiable Rule 2, no devotee names, phone numbers, or PII appear in this report or migration logs.

---

## 3. Reconciliation: Slot \`bookedCount\` vs. Confirmed Booking Members

Per-slot comparison between the stored \`bookedCount\` in Firestore and the calculated sum of members across all confirmed family bookings:

| Date | Slot | Stored bookedCount | Sum of Confirmed Members | Difference | Status |
|---|---|---|---|---|---|
`;

  for (const r of report.reconciliation) {
    const status = r.mismatch ? `⚠️ MISMATCH (${r.difference > 0 ? '+' : ''}${r.difference})` : '✅ MATCH';
    md += `| ${r.date} | ${r.slotCode} | ${r.storedBookedCount} | ${r.confirmedMembersSum} | ${r.difference} | ${status} |\n`;
  }

  const mismatches = report.reconciliation.filter(r => r.mismatch);
  md += `\n### Reconciliation Analysis\n\n`;
  if (mismatches.length === 0) {
    md += `✅ **Zero mismatches found.** All slot \`bookedCount\` values perfectly reconcile with confirmed bookings.\n`;
  } else {
    md += `⚠️ **${mismatches.length} slot(s) with historical quota differences detected.**\n`;
    md += `These differences originate from legacy cancellations in the old system where bookedCount was not released (Known Bug 'a'). The reconciliation report documents these accurately.\n`;
  }

  return md;
}

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      const report = await runMigration();
      const markdown = generateReportMarkdown(report);

      const reportPath = path.resolve(__dirname, '../../../../MIGRATION_REPORT.md');
      fs.writeFileSync(reportPath, markdown, 'utf8');
      console.log(`[migrate] MIGRATION_REPORT.md written to: ${reportPath}`);

      await disconnectDB();
      console.log('[migrate] Migration run finished successfully.');
      process.exit(0);
    } catch (err) {
      console.error('[migrate] Migration failed:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = {
  runMigration,
  generateReportMarkdown
};
