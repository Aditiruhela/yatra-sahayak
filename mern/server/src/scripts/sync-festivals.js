const { connectDB, disconnectDB } = require('../config/db');
const { syncFestivals } = require('../services/panchangService');

async function main() {
  await connectDB();
  console.log('[sync-festivals] Starting festival synchronization...');
  const result = await syncFestivals();
  console.log('[sync-festivals] Result:', result);
  await disconnectDB();
}

if (require.main === module) {
  main();
}

module.exports = { main };

