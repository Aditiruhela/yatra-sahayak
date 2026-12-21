/**
 * seed-demo-lockers.js — Explicit development/academic demo locker initializer.
 *
 * SAFETY GUARD: Refuses to run when NODE_ENV === 'production' so live Atlas data
 * is never seeded automatically with test inventory.
 */

const { connectDB, disconnectDB } = require('../config/db');
const Locker = require('../models/Locker');

const DEMO_LOCKERS = [
  ...Array.from({ length: 8 }, (_, i) => ({
    lockerNumber: `G1-S${String(i + 1).padStart(2, '0')}`,
    counterLocation: 'Gate 1 Cloakroom',
    sizeCategory: 'small',
    compatibleCategories: ['phone'],
    maxItems: 4
  })),
  ...Array.from({ length: 8 }, (_, i) => ({
    lockerNumber: `G1-M${String(i + 1).padStart(2, '0')}`,
    counterLocation: 'Gate 1 Cloakroom',
    sizeCategory: 'medium',
    compatibleCategories: ['phone', 'backpack', 'luggage'],
    maxItems: 6
  })),
  ...Array.from({ length: 6 }, (_, i) => ({
    lockerNumber: `G3-L${String(i + 1).padStart(2, '0')}`,
    counterLocation: 'Gate 3 Cloakroom',
    sizeCategory: 'large',
    compatibleCategories: ['phone', 'backpack', 'luggage', 'suitcase'],
    maxItems: 8
  })),
  ...Array.from({ length: 4 }, (_, i) => ({
    lockerNumber: `G3-X${String(i + 1).padStart(2, '0')}`,
    counterLocation: 'Gate 3 Cloakroom',
    sizeCategory: 'xl',
    compatibleCategories: ['backpack', 'luggage', 'suitcase'],
    maxItems: 10
  }))
];

async function seedDemoLockers() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Safety block: seed-demo-lockers.js is strictly forbidden in production mode.');
  }

  let created = 0;
  for (const spec of DEMO_LOCKERS) {
    const res = await Locker.updateOne(
      { lockerNumber: spec.lockerNumber },
      { $setOnInsert: { ...spec, status: 'available', updatedBy: 'seed-demo-lockers' } },
      { upsert: true }
    );
    if (res.upsertedCount > 0) created += 1;
  }
  return { totalDefined: DEMO_LOCKERS.length, newlyCreated: created };
}

if (require.main === module) {
  (async () => {
    try {
      if (process.env.NODE_ENV === 'production') {
        console.error('[Seed Lockers] Refusing execution in NODE_ENV=production.');
        process.exit(1);
      }
      await connectDB();
      const summary = await seedDemoLockers();
      console.log(`[Seed Lockers] Completed: ${summary.newlyCreated} new lockers created (${summary.totalDefined} total defined).`);
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      console.error('[Seed Lockers] Error:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = { seedDemoLockers, DEMO_LOCKERS };
