const { connectDB, disconnectDB } = require('../config/db');
const { seedDefaultUsers } = require('../controllers/authController');
const { syncFestivals } = require('../services/panchangService');
const Family = require('../models/Family');
const Slot = require('../models/Slot');

async function seed() {
  await connectDB();
  console.log('[Seed] Seeding database...');

  await seedDefaultUsers();
  await syncFestivals();

  console.log('[Seed] Database successfully seeded with admin/staff users and festival dates.');
  await disconnectDB();
}

if (require.main === module) {
  seed();
}

module.exports = { seed };

