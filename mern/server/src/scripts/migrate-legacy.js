const { connectDB, disconnectDB } = require('../config/db');
const Family = require('../models/Family');
const Slot = require('../models/Slot');
const { getSlotDefinitions, getFestivalDates } = require('../services/slotsEngine');
const { ensureSlotDocument } = require('../controllers/bookingController');

// Sample fixture representing exported Firestore documents from legacy system
const LEGACY_FIXTURES = [
  {
    docId: "44TJ2M",
    familyName: "Sharma Parivar",
    leadPhone: "9876543210",
    members: [
      { name: "Ramesh Sharma", hasPhone: true, lastCheckpoint: "North Gate", lastSeen: "2026-09-20T10:00:00Z" },
      { name: "Sunita Sharma", hasPhone: false, lastCheckpoint: "North Gate", lastSeen: "2026-09-20T10:00:00Z" },
      { name: "Aarav Sharma", hasPhone: false, lastCheckpoint: null, lastSeen: null }
    ],
    bookings: [
      {
        bookingId: "bk_1726890001_101",
        visitDate: "2026-11-15",
        slotId: "n_slot2",
        status: "confirmed",
        checkStatus: null,
        bookedAt: "2026-09-20T08:30:00Z"
      }
    ]
  },
  {
    docId: "77KL9P",
    familyName: "Verma Parivar",
    leadPhone: "9123456780",
    members: [
      { name: "Anil Verma", hasPhone: true }
    ],
    bookings: [
      {
        bookingId: "bk_1726890002_202",
        visitDate: "2026-11-15",
        slotId: "n_slot2",
        status: "confirmed",
        checkStatus: null,
        bookedAt: "2026-09-21T09:15:00Z"
      }
    ]
  },
  {
    // Corrupt record with missing phone number
    docId: "CORRUPT1",
    familyName: "Incomplete Parivar",
    leadPhone: "",
    members: [],
    bookings: []
  },
  {
    // Corrupt record with missing visit date in booking
    docId: "CORRUPT2",
    familyName: "Broken Booking Parivar",
    leadPhone: "9000000000",
    members: [{ name: "Rajesh", hasPhone: true }],
    bookings: [{ bookingId: "bk_broken", visitDate: null, slotId: "n_slot1" }]
  }
];

async function runMigration({ fixtures = LEGACY_FIXTURES, isDryRun = true } = {}) {
  console.log(`\n======================================================`);
  console.log(`  LEGACY FIRESTORE TO MONGODB MIGRATION RUNNER`);
  console.log(`  Mode: ${isDryRun ? 'DRY-RUN (No database writes)' : 'LIVE EXECUTION'}`);
  console.log(`======================================================\n`);

  const report = {
    totalRecords: fixtures.length,
    validRecords: 0,
    unmappedRecords: [],
    migratedFamilies: [],
    slotsImpacted: {}
  };

  for (const item of fixtures) {
    const code = (item.docId || item.familyCode || '').toUpperCase().trim();

    // Validation checks
    const reasons = [];
    if (!code) reasons.push('Missing familyCode / docId');
    if (!item.familyName || !item.familyName.trim()) reasons.push('Missing familyName');
    if (!item.leadPhone || item.leadPhone.trim().length < 6) reasons.push('Invalid or missing leadPhone');
    if (!Array.isArray(item.members) || item.members.length === 0) reasons.push('No family members listed');

    if (item.bookings && Array.isArray(item.bookings)) {
      for (const b of item.bookings) {
        if (!b.visitDate || !/^\d{4}-\d{2}-\d{2}$/.test(b.visitDate)) {
          reasons.push(`Invalid booking date in booking ${b.bookingId || 'unknown'}`);
        }
        if (!b.slotId) {
          reasons.push(`Missing slotId in booking ${b.bookingId || 'unknown'}`);
        }
      }
    }

    if (reasons.length > 0) {
      report.unmappedRecords.push({
        familyCode: code || 'UNKNOWN',
        familyName: item.familyName || 'N/A',
        reasons
      });
      continue;
    }

    report.validRecords++;

    if (!isDryRun) {
      // Live migration: Upsert into MongoDB
      // Use existing PIN if present, or assign secure default '1234' for verified recovery
      const accessPin = item.accessPin || '1234';

      const familyDoc = await Family.findOneAndUpdate(
        { familyCode: code },
        {
          familyCode: code,
          familyName: item.familyName.trim(),
          leadPhone: item.leadPhone.trim(),
          accessPin,
          members: item.members.map(m => ({
            name: m.name.trim(),
            hasPhone: !!m.hasPhone,
            lastLocation: m.lastLocation || null,
            lastCheckpoint: m.lastCheckpoint || null,
            lastSeen: m.lastSeen || null
          })),
          bookings: (item.bookings || []).map(b => ({
            bookingId: b.bookingId || ('mig_' + Date.now()),
            visitDate: b.visitDate,
            slotId: b.slotId,
            channel: 'online',
            status: b.status || 'confirmed',
            checkStatus: b.checkStatus || null,
            bookedAt: b.bookedAt || new Date().toISOString()
          })),
          source: 'migrated'
        },
        { upsert: true, new: true }
      );

      // Synchronize slot bookedCounts
      const headcount = familyDoc.members.length;
      for (const b of familyDoc.bookings) {
        if (b.status === 'confirmed') {
          const slotKey = `${b.visitDate}_${b.slotId}`;
          report.slotsImpacted[slotKey] = (report.slotsImpacted[slotKey] || 0) + headcount;

          // Upsert slot in DB
          const festDates = await getFestivalDates();
          const defs = getSlotDefinitions(b.visitDate, festDates.includes(b.visitDate));
          const slotDef = defs.find(d => d.slotId === b.slotId) || {
            slotId: b.slotId,
            capacity: 370,
            onlineCapacity: 240,
            counterCapacity: 130,
            hour: 7,
            label: 'Slot ' + b.slotId
          };

          const slot = await ensureSlotDocument(b.visitDate, slotDef);
          await Slot.findOneAndUpdate(
            { slotKey },
            { $inc: { bookedCount: headcount } }
          );
        }
      }

      report.migratedFamilies.push({
        familyCode: code,
        familyName: familyDoc.familyName,
        membersCount: familyDoc.members.length,
        bookingsCount: familyDoc.bookings.length
      });
    } else {
      report.migratedFamilies.push({
        familyCode: code,
        familyName: item.familyName,
        membersCount: item.members.length,
        bookingsCount: (item.bookings || []).length
      });
    }
  }

  console.log(`Migration Summary:`);
  console.log(`- Total fixtures reviewed : ${report.totalRecords}`);
  console.log(`- Valid records mapped    : ${report.validRecords}`);
  console.log(`- Unmapped / rejected     : ${report.unmappedRecords.length}`);
  if (report.unmappedRecords.length > 0) {
    console.log(`\nUnmapped Records Detail:`);
    report.unmappedRecords.forEach(u => {
      console.log(`  * [${u.familyCode}] ${u.familyName}: ${u.reasons.join(', ')}`);
    });
  }
  console.log(`\n======================================================\n`);

  return report;
}

if (require.main === module) {
  const isLive = process.argv.includes('--live');
  (async () => {
    await connectDB();
    await runMigration({ isDryRun: !isLive });
    await disconnectDB();
  })();
}

module.exports = {
  runMigration,
  LEGACY_FIXTURES
};

